import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import type { PortableHttpContract } from '../../../../src/protocols/contracts/http';
import { generateServiceContract } from '../../../../src/artifacts/generation/http/project-contract';
import { external, port, service } from '../../../../src/infrastructure';
import { http } from '../../../../src/protocols/clients/http';
import { ref } from '../../../../src/runtime/resources';
import { tinfra } from '../../../../src/runtime/environment';
import type { ServiceSource } from '../../../../src/runtime/environment/config';

const document = (path: string): PortableHttpContract => ({
  version: 1,
  protocol: 'http',
  sources: [{ id: 'root0/api', sha256: 'a'.repeat(64) }],
  schemas: [],
  operations: [
    {
      id: 'ping',
      method: 'GET',
      path,
      parameters: [],
      responses: [{ status: 204 }],
      source: 'root0/api',
      pointer: '/ping',
    },
  ],
});

const requests: string[] = [];
const server = createServer((request, response) => {
  requests.push(`${request.url} ${request.headers.authorization ?? ''}`);
  response.statusCode = 204;
  response.end();
});
let url = '';
beforeAll(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing address');
  url = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  server.close();
  await once(server, 'close');
});

const borrowed = (at = url) => external({ url: at }, { endpoints: { url: { protocol: 'http' } } });

/** A project whose output directory a run chose, as `--output` does. */
async function output() {
  const directory = await mkdtemp(resolve('packages/tinfra/.tinfra-generated-'));
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });
  vi.stubEnv('TINFRA_OUTPUT_PROJECT', directory);
  vi.stubEnv('TINFRA_OUTPUT_ROOT', join(directory, 'build'));
  await mkdir(join(directory, 'build/contracts'), { recursive: true });
  const generate = async (binding: string, path: string, named = binding) => {
    const { module } = await generateServiceContract(named, document(path));
    await writeFile(join(directory, 'build/contracts', `${binding}.mjs`), module);
  };
  return { directory, generate };
}

/** Calls `ping` on the client that the session of `project` made for `name`. */
async function ping(
  acquired: Promise<AsyncDisposable & { readonly values: object }>,
  name: string,
): Promise<void> {
  await using session = await acquired;
  const value: unknown = Reflect.get(session.values, name);
  const client: unknown = Reflect.get(Object(value), 'client');
  const handle: unknown = Reflect.get(Object(client), 'ping');
  const call: unknown = Reflect.get(Object(handle), 'call');
  if (typeof call !== 'function') throw new Error('Missing ping');
  await Reflect.apply(call, handle, []);
}

it('loads the generated contract of the binding, and again after it is regenerated', async () => {
  const { generate } = await output();
  const project = tinfra.bind('api', borrowed(), {
    client: http.bindGenerated({ credentials: { type: 'bearer', token: 's3cret' } }),
  });
  requests.length = 0;
  await generate('api', '/first');
  await ping(project.runtime.session(['api']), 'api');
  await generate('api', '/second');
  await ping(project.runtime.session(['api']), 'api');
  expect(requests).toEqual(['/first Bearer s3cret', '/second Bearer s3cret']);
});

it('finds the contract of an included binding by its full name in the chosen output', async () => {
  const { generate } = await output();
  const shop = tinfra.bind('api', borrowed(), { client: http.bindGenerated() });
  await generate('shop-api', '/included');
  requests.length = 0;
  await ping(tinfra.include('shop', shop).runtime.session(['shop-api']), 'shop-api');
  expect(requests).toEqual(['/included ']);
});

it('names the command when the contract is missing', async () => {
  await output();
  const project = tinfra.bind('api', borrowed(), { client: http.bindGenerated() });
  await expect(ping(project.runtime.session(['api']), 'api')).rejects.toThrow(
    /generated contract of "api" at .*build\/contracts\/api\.mjs. Run tinfra generate api\./,
  );
});

it('refuses the module of another binding', async () => {
  const { generate } = await output();
  await generate('api', '/other', 'orders');
  const project = tinfra.bind('api', borrowed(), { client: http.bindGenerated() });
  await expect(ping(project.runtime.session(['api']), 'api')).rejects.toThrow(
    'is not the generated contract of "api"',
  );
});

it('keeps the source of a binding that with() redefines', () => {
  const source: ServiceSource = {
    kind: 'express',
    root: '.',
    entry: 'app.ts',
    operation: { id: 'get', path: '/users/:id' },
  };
  const project = tinfra.bind('api', borrowed('http://127.0.0.1:1'), {
    client: http.bindGenerated(),
    source,
  });
  expect(project.with({ api: borrowed() }).sources()).toEqual({ api: { source } });
});

it('exposes only explicit direct web service execution metadata', () => {
  const project = tinfra.bind(
    'site',
    service({
      command: ['bun', 'run', 'dev', 'not exposed'],
      cwd: '/project/site',
      listen: { port: 3000 },
      env: { PRIVATE: 'not exposed' },
      ready: { type: 'http', path: '/' },
    }),
    { source: { kind: 'web', driver: 'playwright' } },
  );
  expect(project.webBinding('site')).toMatchObject({
    command: ['bun', 'run', 'dev', '[protected]'],
    cwd: '/project/site',
    port: 3000,
    driver: 'playwright',
  });
  expect(project.webBinding('site')).not.toHaveProperty('env');
  const metadata = project.webBinding('site');
  expect(typeof metadata?.containsProtected).toBe('function');
  expect(metadata?.containsProtected('prefix not exposed suffix')).toBe(true);
  expect(metadata?.containsProtected('/not%20exposed')).toBe(true);
  expect(metadata?.containsProtected('/not%2520exposed')).toBe(true);
  expect(metadata?.containsProtected('public')).toBe(false);
  const puppeteer = tinfra.bind(
    'puppeteer',
    service({
      command: ['bun', 'run', 'dev'],
      cwd: '/project/site',
      listen: { port: 3001 },
      ready: { type: 'http', path: '/' },
    }),
    { source: { kind: 'web', driver: 'puppeteer' } },
  );
  expect(puppeteer.webBinding('puppeteer')).toMatchObject({ driver: 'puppeteer', port: 3001 });
  let factoryCalls = 0;
  const factory = tinfra.bind(
    'dynamic',
    () => {
      factoryCalls += 1;
      return service({
        command: ['bun', 'run', 'dev'],
        listen: { port: 3000 },
        ready: { type: 'http', path: '/' },
      });
    },
    { source: { kind: 'web', driver: 'puppeteer' } },
  );
  expect(factory.webBinding('dynamic')).toBeUndefined();
  expect(factoryCalls).toBe(0);
});

it('publishes no web port unless the service declares a number', () => {
  const reserved = port();
  const web = { source: { kind: 'web', driver: 'playwright' } } as const;
  const ready = { type: 'http', path: '/' } as const;
  const command = ['node', 'server.js'];
  const referenced = service({ command, ready, listen: { port: ref(reserved, 'port') } });
  const project = tinfra
    .bind('announced', service({ command, ready }), web)
    .bind('allocated', service({ command, ready, listen: { env: 'PORT' } }), web)
    .bind('referenced', referenced, web);
  for (const name of ['announced', 'allocated', 'referenced'])
    expect(project.webBinding(name)).toBeUndefined();
});

it('treats short configured values as protected without treating an empty value as a secret', () => {
  const project = tinfra.bind(
    'site',
    service({
      command: ['node', 'example'],
      listen: { port: 3000 },
      env: { SHORT: 'x', EMPTY: '' },
      ready: { type: 'http', path: '/' },
    }),
    { source: { kind: 'web', driver: 'playwright' } },
  );
  const metadata = project.webBinding('site');
  expect(metadata?.command).toEqual(['node', '[protected]']);
  expect(metadata?.containsProtected('%78')).toBe(true);
  expect(metadata?.containsProtected('safe')).toBe(false);
});
