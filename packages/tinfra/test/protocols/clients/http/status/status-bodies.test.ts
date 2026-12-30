import { describe, expect, it } from 'vitest';
import { http } from 'tinfra/protocols';
import { paramsSchema, stringSchema, userSchema } from '../client/fixtures';

describe('status-aware HTTP operations', () => {
  const declared = http.define({
    user: {
      method: 'GET',
      path: '/users/:id',
      params: paramsSchema,
      response: userSchema,
      responses: { 200: userSchema, 404: stringSchema },
    },
  });

  it('accepts empty declared bodies and rejects unexpected content', async () => {
    const bodyless = http.define({
      health: {
        method: 'GET',
        path: '/health',
        response: stringSchema,
        responses: { 204: undefined, 200: undefined },
      },
    });
    const empty = http.client({
      baseUrl: 'http://example.test',
      contract: bodyless,
      fetch: async () => new Response(null, { status: 204 }),
    });
    await expect(empty.call('health')).resolves.toBeUndefined();
    const extra = http.client({
      baseUrl: 'http://example.test',
      contract: bodyless,
      fetch: async () => new Response('unexpected'),
    });
    await expect(extra.result('health')).rejects.toMatchObject({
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
    await expect(client.call('user', { id: 'u' })).rejects.toMatchObject({
      name: 'HttpValidationError',
    });
    await expect(client.result('user', { id: 'u' })).rejects.toMatchObject({
      name: 'HttpValidationError',
    });
    expect((await client.raw('user', { id: 'u' })).responseValidation).toMatchObject({
      ok: false,
      error: { name: 'HttpValidationError' },
    });
  });
});
