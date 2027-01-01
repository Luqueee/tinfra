import { createServer } from 'node:http';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { external } from '../../../../src/infrastructure';
import { http } from '../../../../src/protocols/clients/http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';

const text: StandardSchemaV1<unknown, string> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) =>
      typeof value === 'string' ? { value } : { issues: [{ message: 'Expected a string' }] },
  },
};
const contract = http.define({
  hello: { method: 'GET', path: '/hello', responses: { 200: text } },
});

const server = createServer((_req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify('world'));
});
let url = '';
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  url = typeof address === 'object' && address ? `http://127.0.0.1:${address.port}` : '';
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const borrowed = (at: string) =>
  external({ url: at }, { endpoints: { url: { protocol: 'http' } } });

describe('a resource bound with a contract', () => {
  it('gives the test its outputs and a client aimed at its url', async () => {
    const t = tinfra.bind('api', borrowed(url), { client: http.bind(contract) });
    await using env = await t.start({ needs: ['api'] });
    expect(env.values.api.url).toBe(url);
    expect(await env.values.api.client.hello.call()).toBe('world');
  });

  it('keeps the client when the resource is redefined with with()', async () => {
    const t = tinfra.bind('api', borrowed('http://127.0.0.1:1'), {
      client: http.bind(contract),
      startupTimeoutMs: 1000,
    });
    await using env = await t.with({ api: borrowed(url) }).start({ needs: ['api'] });
    expect(await env.values.api.client.hello.call()).toBe('world');
  });

  it('builds the client in a worker that only attaches to outputs', async () => {
    const t = tinfra.bind('api', borrowed(url), { client: http.bind(contract) });
    await using host = await t.runtime.host();
<<<<<<< HEAD
    await using session = await t.runtime.session(['api'], { outputs: host.outputs });
    expect(await session.values.api.client.hello.call()).toBe('world');
  });
});

describe('a resource that cannot serve `http.bind`', () => {
  it('is refused before anything starts, naming the binding and what to declare', async () => {
    const t = tinfra.bind('api', external({ url: 'http://127.0.0.1:1' }), {
      client: http.bind(contract),
    });
    await expect(t.runtime.session(['api'])).rejects.toThrow(
      `Binding "api", client: it needs the http endpoint "url", and the resource declares no endpoint with that name; declare it with endpoints: { url: { protocol: 'http' } }`,
    );
  });

  it('refuses a manual contract as `contract`', () => {
    expect(() =>
      tinfra.bind('api', borrowed('http://127.0.0.1:1'), {
        // @ts-expect-error -- a manual contract is bound with `http.bind`
        contract,
      }),
    ).toThrow('client: http.bind(contract)');
=======
    await using session = await t.runtime.session(['api'], { connection: host.connection });
    expect(await session.values.api.client.call('hello')).toBe('world');
>>>>>>> origin/redesign/0.12
  });
});
