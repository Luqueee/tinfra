import { external } from '../../../../src/infrastructure';
import { ref } from '../../../../src';
import type { KeyValueClient } from '../../../../src/protocols';
import type { Resource } from '../../../../src';
import type { BindingOptions } from '../../../../src/runtime/environment/types';
import { describe, expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';

type Outputs = { url: string };

/** An owned server that starts a new instance every time it is acquired and records it in `log`. */
function server(log: string[], extra: Partial<Resource<Outputs>> = {}): Resource<Outputs> {
  let started = 0;
  return {
    kind: 'server',
    config: {},
    inputs: {},
    provider: {
      kind: 'server',
      ownership: 'owned',
      outputs: ['url'],
      async acquire() {
        const id = ++started;
        log.push(`start ${id}`);
        return {
          outputs: { url: `server${id}` },
          ready: async () => {},
          release: async () => void log.push(`stop ${id}`),
        };
      },
    },
    ...extra,
  };
}

function service(log: string[], upstream: ReturnType<typeof ref>): Resource<Outputs> {
  return {
    kind: 'service',
    config: {},
    inputs: { upstream },
    provider: {
      kind: 'service',
      ownership: 'owned',
      outputs: ['url'],
      async acquire(_config, { upstream: url }, { id }) {
        log.push(`start ${id} on ${url}`);
        return {
          outputs: { url: `${url}/${id}` },
          ready: async () => {},
          release: async () => void log.push(`stop ${id}`),
        };
      },
    },
  };
}

describe('fresh', () => {
  it('starts a new instance per test and stops it when the test closes, even if it failed', async () => {
    const log: string[] = [];
    const t = tinfra.bind('cache', server(log), { fresh: 'test' });
    await using session = await t.runtime.session(['cache']);
    expect(log).toEqual([]);
    const first = await session.test(['cache']);
    const second = await session.test(['cache']);
    expect([first.values.cache.url, second.values.cache.url]).toEqual(['server1', 'server2']);
    await first.close({ failed: true });
    expect(log).toEqual(['start 1', 'start 2', 'stop 1']);
    await second.close();
    expect(log).toEqual(['start 1', 'start 2', 'stop 1', 'stop 2']);
  });

  it('starts one instance per suite, shared by its tests', async () => {
    const log: string[] = [];
    const t = tinfra.bind('cache', server(log), { fresh: 'suite' });
    await using session = await t.runtime.session(['cache']);
    const suite = await session.suite(['cache']);
    const test = await suite.test(['cache']);
    const other = await session.suite(['cache']);
    expect(test.values.cache.url).toBe('server1');
    expect(other.values.cache.url).toBe('server2');
    await suite.close();
    expect(log).toEqual(['start 1', 'start 2', 'stop 1']);
  });

  it('restarts the services that depend on it in the same scope', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('cache', server(log), { fresh: 'test' })
      .bind('api', ({ cache }) => service(log, ref(cache, 'url')));
    await using session = await t.runtime.session(['api']);
    const test = await session.test(['api']);
    expect(test.values.api.url).toBe('server1/api');
    await test.close();
    expect(log).toEqual(['start 1', 'start api on server1', 'stop api', 'stop 1']);
  });

  it('hands each test a client of its own server and closes it before the server stops', async () => {
    const log: string[] = [];
    const store: Resource<Outputs> = server(log, {
      store: {
        client: async ({ url }) => {
          log.push(`open ${url}`);
          const client: KeyValueClient = {
            get: async () => url,
            set: async () => {},
            delete: async () => true,
            exists: async () => true,
            count: async () => 0,
            keys: async () => [],
            ttl: async () => null,
            database: async () => client,
            publish: async () => 0,
            channels: async () => [],
            subscribe: async () => {
              throw new Error('not used');
            },
            [Symbol.asyncDispose]: async () => void log.push(`close ${url}`),
          };
          return client;
        },
      },
    });
    const t = tinfra.bind('cache', store, { fresh: 'test', store: true });
    await using session = await t.runtime.session(['cache']);
    const test = await session.test(['cache']);
    expect(await test.values.cache.client.get('k')).toBe('server1');
    await test.close();
    expect(log).toEqual(['start 1', 'open server1', 'close server1', 'stop 1']);
  });

  it('refuses a borrowed resource and the combination with isolate', async () => {
    const borrowed: Resource = external({ url: 'x' });
    const t = tinfra.bind('cache', borrowed, { fresh: 'test' });
    await expect(t.runtime.session(['cache'])).rejects.toMatchObject({
      code: 'isolation_unsupported',
    });
    const options: BindingOptions = { fresh: 'test', isolate: 'test' };
    expect(() => tinfra.bind('cache', server([]), options)).toThrow(
      'choose a new instance or a private copy',
    );
  });

  it('rejects a value of a longer scope that needs a fresh binding', () => {
    const t = tinfra.bind('cache', server([]), { fresh: 'test' });
    expect(() => t.value('seed', () => 1, { scope: 'session', needs: ['cache'] })).toThrow(
      'fresh per test',
    );
  });
});
