import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ref } from '../../../src';
import type { Ref, Resource } from '../../../src';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { generateServiceContract } from '../../../src/artifacts/generation/http/project-contract';
import { generateWebModel, writeArtifacts } from '../../../src/artifacts';
import { external } from '../../../src/infrastructure';
import { http } from '../../../src/protocols/clients/http';
import { webClient } from '../../../src/protocols/clients/web/session';
import type { WebDriver } from '../../../src/protocols/clients/web/driver';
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

  it('reads a generated contract from the run output and a web model from the included one', async () => {
    const { directory, child, url, calls, driver } = await includedOutputs();
    const resource = external({ url }, { endpoints: { url: { protocol: 'http' } } });
    const web = {
      clientScope: 'test' as const,
      client: webClient({ driver, model: 'site', root: pathToFileURL(`${child}/`) }),
    };
    const shop = Object.assign(
      tinfra.bind('api', resource, { client: http.bindGenerated() }).bind('site', resource, web),
      { output: 'child-output' },
    );
    vi.stubEnv('TINFRA_OUTPUT_PROJECT', directory);
    vi.stubEnv('TINFRA_OUTPUT_ROOT', join(directory, 'build'));
    await using session = await tinfra
      .include('shop', shop)
      .runtime.session(['shop-api', 'shop-site']);
    await using suite = await session.suite(['shop-api', 'shop-site']);
    await using test = await suite.test(['shop-api', 'shop-site']);
    const ping: unknown = Reflect.get(Object(test.values['shop-api'].client), 'ping');
    const call: unknown = Reflect.get(Object(ping), 'call');
    if (typeof call !== 'function') throw new Error('Missing ping');
    await Reflect.apply(call, ping, []);
    await test.values['shop-site'].client.open('home');
    expect(calls).toEqual(['GET /ping', `open ${url}/child`]);
  });
});

/** A run output with the contract of `shop-api`, and a child project with its own web model. */
async function includedOutputs() {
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

  const child = join(directory, 'child');
  const model = new TextEncoder().encode(
    JSON.stringify({
      version: 1,
      protocol: 'web',
      pages: [
        {
          id: 'home',
          path: '/child',
          provenance: { kind: 'declared', source: 'web.json' },
          elements: [],
        },
      ],
    }),
  );
  await mkdir(join(child, 'child-output/site'), { recursive: true });
  await writeFile(join(child, 'web.json'), model);
  await writeArtifacts(
    generateWebModel({ id: 'web.json', model: 'site', bytes: model }),
    join(child, 'child-output/site'),
  );
  return {
    directory,
    child,
    url: `http://127.0.0.1:${address.port}`,
    calls,
    driver: fakeDriver(calls),
  };
}

/** A browser that only records where its pages go. */
function fakeDriver(calls: string[]): WebDriver {
  const capabilities = { request: false, response: false };
  return {
    name: 'fake',
    bodyCapabilities: capabilities,
    launch: async () => ({
      bodyCapabilities: capabilities,
      newContext: async () => ({
        events: (async function* () {})(),
        newPage: async () => ({
          native: null,
          goto: async (target) => void calls.push(`open ${target}`),
          close: async () => {},
          locate: () => {
            throw new Error('No elements');
          },
        }),
        close: async () => {},
        [Symbol.asyncDispose]: async () => {},
      }),
      close: async () => {},
      [Symbol.asyncDispose]: async () => {},
    }),
  };
}
