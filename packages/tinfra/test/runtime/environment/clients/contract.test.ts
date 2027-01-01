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
  hello: { method: 'GET', path: '/hello', response: text },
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

describe('a resource bound with a contract', () => {
  it('gives the test its outputs and a client aimed at its url', async () => {
    const t = tinfra.bind('api', external({ url }), { contract });
    await using env = await t.start({ needs: ['api'] });
    expect(env.values.api.url).toBe(url);
    expect(await env.values.api.client.call('hello')).toBe('world');
  });

  it('keeps the client when the resource is redefined with with()', async () => {
    const t = tinfra.bind('api', external({ url: 'http://127.0.0.1:1' }), {
      contract,
      startupTimeoutMs: 1000,
    });
    await using env = await t.with({ api: external({ url }) }).start({ needs: ['api'] });
    expect(await env.values.api.client.call('hello')).toBe('world');
  });

  it('builds the client in a worker that only attaches to outputs', async () => {
    const t = tinfra.bind('api', external({ url }), { contract });
    await using host = await t.runtime.host();
    await using session = await t.runtime.session(['api'], { connection: host.connection });
    expect(await session.values.api.client.call('hello')).toBe('world');
  });
});
