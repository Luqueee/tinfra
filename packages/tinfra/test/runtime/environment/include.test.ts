import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, relative, resolve } from 'node:path';
import { ref } from '../../../src';
import type { Ref, Resource } from '../../../src';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { generateServiceContract } from '../../../src/artifacts/generation/http/project-contract';
import { external } from '../../../src/infrastructure';
import { http } from '../../../src/protocols/clients/http';
import { tinfra } from '../../../src/runtime/environment';

type Outputs = { url: string; seen: string };

/** A resource whose `seen` output echoes the inputs it received. */
function echo(name: string, inputs: Record<string, string | Ref> = {}): Resource<Outputs> {
  return {
    kind: 'echo',
    config: {},
    inputs,
    provider: {
      kind: 'echo',
      ownership: 'owned',
      outputs: ['url', 'seen'],
      async acquire(_config, received) {
        return {
          outputs: { url: `url:${name}`, seen: Object.values(received).join(',') },
          ready: async () => {},
          release: async () => {},
        };
      },
    },
  };
}

const project = (name: string) =>
  tinfra
    .bind('db', echo(`${name}-db`))
    .bind('api', ({ db }) => echo(`${name}-api`, { DB: ref(db, 'url') }));

describe('include', () => {
  it('gives two projects with the same names their own prefix, and their references follow', async () => {
    const both = tinfra.include('billing', project('billing')).include('web', project('web'));
    {
      await using env = await both.start({ needs: ['billing-api', 'web-api'] });
      expect(env.values['billing-api'].seen).toBe('url:billing-db');
      expect(env.values['web-api'].seen).toBe('url:web-db');
    }
  });

  it('leaves the project working on its own', async () => {
    const alone = project('billing');
    tinfra.include('billing', alone);
    await using env = await alone.start({ needs: ['api'] });
    expect(env.values.api.seen).toBe('url:billing-db');
  });

  it('passes the values a value binding needs under their prefixed names', async () => {
    const withValue = project('p').value('label', ({ api }) => `got ${api.url}`, {
      scope: 'session',
      needs: ['api'],
    });
    await using env = await tinfra.include('p', withValue).start({ needs: ['p-label'] });
    expect(env.values['p-label']).toBe('got url:p-api');
  });

  it('rejects a clash after prefixing, naming both names', () => {
    const taken = tinfra.bind('a-api', echo('x'));
    expect(() => taken.include('a', project('a'))).toThrow(/"api" of "a" as "a-api"/);
  });

  it('rejects a prefix that is not a valid name', () => {
    expect(() => tinfra.include('Bad_Prefix', project('a'))).toThrow('Prefix "Bad_Prefix"');
  });

  it.each(['the run', 'its configuration'])(
    'reads the contract of an included binding from the output of the including project, set by %s',
    async (from) => {
      const { directory, url, calls } = await runOutput();
      const resource = external({ url }, { endpoints: { url: { protocol: 'http' } } });
      const shop = Object.assign(tinfra.bind('api', resource, { client: http.bindGenerated() }), {
        output: 'child-output',
      });
      const build = join(directory, 'build');
      if (from === 'the run') {
        vi.stubEnv('TINFRA_OUTPUT_PROJECT', directory);
        vi.stubEnv('TINFRA_OUTPUT_ROOT', build);
      }
      const parent = Object.assign(tinfra.bind('own', echo('x')), {
        output: from === 'the run' ? 'unused' : relative('.', build),
      });
      await using session = await parent.include('shop', shop).runtime.session(['shop-api']);
      await using suite = await session.suite(['shop-api']);
      await using test = await suite.test(['shop-api']);
      const ping: unknown = Reflect.get(Object(test.values['shop-api'].client), 'ping');
      const call: unknown = Reflect.get(Object(ping), 'call');
      if (typeof call !== 'function') throw new Error('Missing ping');
      await Reflect.apply(call, ping, []);
      expect(calls).toEqual(['GET /ping']);
    },
  );
});

/** A run output with the contract of `shop-api`, and the service it calls. */
async function runOutput() {
  const directory = await mkdtemp(resolve('packages/tinfra/.tinfra-include-'));
  const calls: string[] = [];
  const server = createServer((request, response) => {
    calls.push(`${request.method} ${request.url}`);
    response.statusCode = 204;
    response.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    server.close();
    await rm(directory, { recursive: true, force: true });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing address');
  const { module } = await generateServiceContract('shop-api', {
    version: 1,
    protocol: 'http',
    sources: [{ id: 'root0/api', sha256: 'a'.repeat(64) }],
    schemas: [],
    operations: [
      {
        id: 'ping',
        method: 'GET',
        path: '/ping',
        parameters: [],
        responses: [{ status: 204 }],
        source: 'root0/api',
        pointer: '/ping',
      },
    ],
  });
  await mkdir(join(directory, 'build/contracts'), { recursive: true });
  await writeFile(join(directory, 'build/contracts/shop-api.mjs'), module);

  return { directory, url: `http://127.0.0.1:${address.port}`, calls };
}
