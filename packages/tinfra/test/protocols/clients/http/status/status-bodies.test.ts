import { describe, expect, it } from 'vitest';
import { http } from 'tinfra/protocols';
import { paramsSchema, stringSchema, userSchema } from '../client/fixtures';

describe('status-aware HTTP operations', () => {
  const declared = http.define({
    user: {
      method: 'GET',
      path: '/users/{id}',
      input: { path: paramsSchema },
      responses: { 200: userSchema, 404: stringSchema },
    },
  });

  it('accepts empty declared bodies and rejects unexpected content', async () => {
    const bodyless = http.define({
      health: {
        method: 'GET',
        path: '/health',
        responses: { 204: undefined, 200: undefined },
      },
    });
    const empty = http.client({
      baseUrl: 'http://example.test',
      contract: bodyless,
      fetch: async () => new Response(null, { status: 204 }),
    });
    await expect(empty.health.call()).resolves.toBeUndefined();
    const extra = http.client({
      baseUrl: 'http://example.test',
      contract: bodyless,
      fetch: async () => new Response('unexpected'),
    });
    await expect(extra.health.result()).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'response',
    });
  });

  it('rejects undeclared JSON media types consistently in every mode', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: declared,
      fetch: async () =>
        new Response('{"id":"u","name":"Ada"}', {
          headers: { 'content-type': 'text/plain' },
        }),
    });
    await expect(client.user.call({ path: { id: 'u' } })).rejects.toMatchObject({
      name: 'HttpValidationError',
    });
    await expect(client.user.result({ path: { id: 'u' } })).rejects.toMatchObject({
      name: 'HttpValidationError',
    });
    expect((await client.user.exchange({ path: { id: 'u' } })).responseValidation).toMatchObject({
      ok: false,
      error: { name: 'HttpValidationError' },
    });
  });
});
