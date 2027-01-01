import { createServer } from 'node:http';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { external } from '../../../../src/infrastructure';
import { http } from '../../../../src/protocols/clients/http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
  slow: { method: 'GET', path: '/slow', responses: { 200: text } },
});

/** The requests for `/slow`, which the server answers only when a test says so. */
const held: (() => void)[] = [];

const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  const answer = () => res.end(JSON.stringify('world'));
  if (req.url === '/slow') held.push(answer);
  else answer();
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

  it('ends only the calls of the test that ends, on a client that tests share', async () => {
    const t = tinfra.bind('api', borrowed(url), { client: http.bind(contract) });
    await using session = await t.runtime.session(['api']);
    const first = await session.test(['api']);
    await using second = await session.test(['api']);
    const ended = first.values.api.client.slow.call().then(
      () => 'answered',
      () => 'cancelled',
    );
    const pending = second.values.api.client.slow.call();
    await vi.waitFor(() => expect(held).toHaveLength(2));
    await first.close();
    expect(await ended).toBe('cancelled');
    for (const answer of held.splice(0)) answer();
    expect(await pending).toBe('world');
    expect(await session.values.api.client.hello.call()).toBe('world');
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
    await using session = await t.runtime.session(['api'], { connection: host.connection });
    expect(await session.values.api.client.hello.call()).toBe('world');
  });
});

describe('a resource that cannot serve `http.bind`', () => {
  it('is refused before anything starts, naming the binding and what to declare', async () => {
    const t = tinfra.bind('api', external({ url: 'http://127.0.0.1:1' }), {
      // @ts-expect-error -- a borrowed string without metadata proves no protocol
      client: http.bind(contract),
    });
    await expect(t.runtime.session(['api'])).rejects.toThrow(
      `Binding "api", client: it needs the http endpoint "url", and the resource declares no endpoint with that name; declare it with endpoints: { url: { protocol: 'http' } }`,
    );
  });
});
