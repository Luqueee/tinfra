import { describe, expect, it, vi } from 'vitest';
import { http } from 'tinfra/protocols';
import { contract, paramsSchema, stringSchema, userSchema } from '../client/fixtures';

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

  it('limits streamed bytes and awaits source cancellation', async () => {
    const cancel = vi.fn();
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: declared,
      fetch: async () =>
        new Response(
          new ReadableStream({
            start(stream) {
              stream.enqueue(new Uint8Array(600_000));
              stream.enqueue(new Uint8Array(600_000));
            },
            cancel,
          }),
          { headers: { 'content-type': 'application/json', 'content-length': '1' } },
        ),
    });
    const raw = await client.raw('user', { id: 'u' });
    expect(raw.responseValidation).toMatchObject({
      ok: false,
      error: { name: 'HttpValidationError', phase: 'response' },
    });
    expect(raw.response.bodyUsed).toBe(true);
    expect(raw.body).toBeUndefined();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('propagates errors from cancellation of an oversized response', async () => {
    const reason = new Error('Cancel failed');
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: declared,
      fetch: async () =>
        new Response(
          new ReadableStream({
            start(stream) {
              stream.enqueue(new Uint8Array(1_048_577));
            },
            cancel() {
              throw reason;
            },
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    });
    await expect(client.raw('user', { id: 'u' })).rejects.toBe(reason);
  });

  it('rejects legacy responses over the body limit', async () => {
    const body = 'a'.repeat(1_048_577);
    const client = http.client({
      baseUrl: 'http://example.test',
      contract,
      fetch: async () => Response.json(body),
    });
    await expect(client.call('health')).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'response',
      issues: [{ message: 'Response body exceeds 1048576 bytes' }],
    });
  });

  it('propagates cancellation during raw response validation', async () => {
    const reason = new DOMException('Canceled', 'AbortError');
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: declared,
      fetch: async () =>
        new Response(new ReadableStream({ start: (stream) => stream.error(reason) }), {
          headers: { 'content-type': 'application/json' },
        }),
    });
    await expect(client.raw('user', { id: 'u' })).rejects.toBe(reason);
  });
});
