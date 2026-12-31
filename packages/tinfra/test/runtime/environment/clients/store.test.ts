import { external } from '../../../../src/infrastructure';
import type { KeyValueClient } from '../../../../src/protocols';
import type { KeyValueSource } from '../../../../src/runtime';
import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';

/** A resource that offers a key-value client and records what happens to it. */
function store(order: string[]) {
  const source: KeyValueSource = {
    client: async (outputs) => {
      order.push(`open ${outputs['url']}`);
      const client: KeyValueClient = {
        get: async (key) => `value of ${key}`,
        set: async () => {},
        delete: async () => true,
        exists: async () => true,
        count: async () => 2,
        keys: async () => [],
        ttl: async () => null,
        database: async () => client,
        publish: async () => 0,
        channels: async () => [],
        subscribe: async () => {
          throw new Error('not used');
        },
        [Symbol.asyncDispose]: async () => void order.push('close client'),
      };
      return client;
    },
  };
  return {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'fake://cache' },
        ready: async () => {},
        release: async () => void order.push('release'),
      }),
    },
    store: source,
  };
}

it('hands the test a key-value client, and closes it before the resource is released', async () => {
  const order: string[] = [];
  const t = tinfra.bind('cache', store(order), { store: true });
  await using env = await t.start({ needs: ['cache'] });
  expect(env.values.cache.url).toBe('fake://cache');
  expect(await env.values.cache.client.get('k')).toBe('value of k');
  expect(await env.values.cache.client.count('*')).toBe(2);
  await env[Symbol.asyncDispose]();
  expect(order).toEqual(['open fake://cache', 'close client', 'release']);
});

it('keeps the client when a binding is redefined with with()', async () => {
  const t = tinfra
    .bind('cache', external({ url: 'x' }), { store: true })
    .with({ cache: store([]) });
  await using env = await t.start({ needs: ['cache'] });
  expect(await env.values.cache.client.exists('k')).toBe(true);
});

it('says so when the resource offers no client, as a borrowed store never does', async () => {
  const t = tinfra.bind('cache', external({ url: 'x' }), { store: true });
  await expect(t.start({ needs: ['cache'] })).rejects.toThrow('offers no key-value client');
});
