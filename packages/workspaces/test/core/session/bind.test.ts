import { tinfra } from 'tinfra';
import { http } from 'tinfra/protocols';
import { afterEach, expect, it, vi } from 'vitest';
import { workspaces } from '../../../src';

const contract = http.define({
  health: { method: 'GET', path: '/health', responses: { 200: undefined } },
});

const release = async () => {};

afterEach(() => vi.unstubAllGlobals());

it('takes an HTTP client bound to its url', async () => {
  const requested: string[] = [];
  vi.stubGlobal('fetch', async (input: string | URL) => {
    requested.push(String(input));
    return new Response(null, { status: 200 });
  });
  const resource = workspaces({
    kind: 'fake',
    connect: async () => ({
      acquire: async () => ({
        ready: async () => ({ url: 'http://127.0.0.1:4321' }),
        release,
      }),
      close: release,
    }),
  })({});
  const t = tinfra.bind('api', resource, { client: http.bind(contract) });
  await using env = await t.start({ needs: ['api'] });

  await env.values.api.client.health.call();
  expect(requested.at(-1)).toBe('http://127.0.0.1:4321/health');
});
