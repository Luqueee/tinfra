import { createServer } from 'node:http';
import { once } from 'node:events';
import { external, port, service } from '../../../../src/infrastructure';
import { ref } from '../../../../src/runtime/resources';
import { generated, tinfra } from '../../../../src';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ServiceSource } from '../../../../src/runtime/environment/config';

interface Client {
  get(input: { path: { id: unknown }; query: { tag: unknown } }): Promise<unknown>;
  post(input: { body: unknown }): Promise<unknown>;
  unexpected(): Promise<unknown>;
}

const contract = generated<Client>({
  definitions: { schema0: { type: 'string' } },
  operations: [
    {
      id: 'get',
      method: 'GET',
      path: '/users/{id}',
      params: [{ name: 'id', schema: 'schema0' }],
      query: [{ name: 'tag', required: true, schema: 'schema0' }],
      responses: [{ status: 204 }, { status: 404 }],
    },
    {
      id: 'post',
      method: 'POST',
      path: '/users',
      body: { required: true, schema: 'schema0' },
      responses: [{ status: 204 }],
    },
    { id: 'unexpected', method: 'GET', path: '/unexpected', responses: [{ status: 204 }] },
  ],
});
const requests: string[] = [];
const server = createServer((request, response) => {
  requests.push(`${request.method} ${request.url}`);
  response.statusCode = request.url?.startsWith('/users/missing')
    ? 404
    : request.url === '/unexpected'
      ? 418
      : 204;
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

it('rejects unexpected manifest properties', () => {
  const invalid = { definitions: {}, operations: [], unexpected: true };
  expect(() => generated<unknown>(invalid)).toThrow();
});
it('binds a generated client and validates requests and statuses', async () => {
  const source: ServiceSource = {
    kind: 'express',
    root: '.',
    entry: 'app.ts',
    operation: { id: 'get', path: '/users/:id' },
  };
  const project = tinfra.bind('api', external({ url: 'http://127.0.0.1:1' }), {
    contract,
    source,
    timeoutMs: 1000,
  });
  const child = project.with({ api: external({ url }) });
  expect(project.sources()).toEqual({ api: { source } });
  expect(child.sources()).toEqual({ api: { source } });
  await using env = await child.start({ needs: ['api'] });
  await env.values.api.client.get({ path: { id: 'a/b' }, query: { tag: 'x y' } });
  expect(requests[0]).toBe('GET /users/a%2Fb?tag=x%20y');
  expect(
    await env.values.api.client.get({ path: { id: 'missing' }, query: { tag: 'x' } }),
  ).toMatchObject({
    status: 404,
  });
  await env.values.api.client.post({ body: 'ok' });
  await expect(
    env.values.api.client.get({ path: { id: 1 }, query: { tag: 'x' } }),
  ).rejects.toThrow();
  await expect(
    env.values.api.client.get({ path: { id: 'x' }, query: { tag: 1 } }),
  ).rejects.toThrow();
  await expect(env.values.api.client.post({ body: 1 })).rejects.toThrow();
  await expect(env.values.api.client.unexpected()).rejects.toThrow();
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
    listen: { port: 3000 },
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
