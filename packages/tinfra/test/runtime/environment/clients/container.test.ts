import { createServer } from 'node:http';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { container } from '../../../../src/infrastructure';
import type { ContainerPlugin } from '../../../../src/runtime';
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
const contract = http.define({ hello: { method: 'GET', path: '/hello', response: text } });

const server = createServer((_req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify('from a container'));
});
let port = 0;
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  port = typeof address === 'object' && address ? address.port : 0;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

// A platform whose "container" is the local server above, published on a known port.
const platform = (): ContainerPlugin => ({
  capability: 'containers',
  run: async () => ({
    id: 'c1',
    host: '127.0.0.1',
    ports: { 3000: port },
    exec: async () => ({ exitCode: 0, stdout: '' }),
    logs: async () => '',
    remove: async () => {},
  }),
  build: async () => 'tinfra-build:test',
  listByLabel: async () => [],
  list: async () => [],
  removeAll: async () => {},
});

describe('a container bound with a contract', () => {
  it('hands the test its outputs and a client typed by the contract', async () => {
    const t = tinfra.use(platform()).bind(
      'api',
      container({
        build: { context: '.' },
        port: 3000,
        ready: { type: 'http', path: '/hello', timeoutMs: 1000 },
        expose: { url: ({ host, port: published }) => `http://${host}:${published}` },
      }),
      { contract },
    );
    await using env = await t.start({ needs: ['api'] });
    expect(env.values.api.url).toBe(`http://127.0.0.1:${port}`);
    expect(await env.values.api.client.call('hello')).toBe('from a container');
  });
});
