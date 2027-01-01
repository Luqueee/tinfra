import { inspect } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { http, HttpResponseParseError, type HttpValidationError } from 'tinfra/protocols';
import { contract } from './fixtures';

describe('HTTP client', () => {
  it('encodes path parameters and rejects invalid values before transport', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ id: 'u1', name: 'Ada' }),
    );
    const client = http.client({ baseUrl: 'http://example.test/api/', contract, fetch });
    const user = await client.getUser.call({ path: { id: 'u/1' } });
    expect(user).toEqual({ id: 'u1', name: 'Ada' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toEqual(new URL('http://example.test/api/users/u%2F1'));
    await expect(client.getUser.call({ path: { id: '' } })).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'request',
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('resolves a base path consistently with or without a trailing slash', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json('ok'));
    for (const baseUrl of ['http://example.test/api', 'http://example.test/api/']) {
      const client = http.client({ baseUrl, contract, fetch });
      await client.health.call();
    }
    expect(
      fetch.mock.calls.map(([url]) => (url instanceof Request ? url.url : url.toString())),
    ).toEqual(['http://example.test/api/health', 'http://example.test/api/health']);
  });

  it('validates successful response bodies and identifies their validation phase', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract,
      fetch: async () => Response.json({ id: 1, name: 'Ada' }),
    });

    await expect(client.getUser.call({ path: { id: 'u1' } })).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'response',
    } satisfies Partial<HttpValidationError>);
  });

  it('reports invalid JSON without quoting the body, and keeps it in the exchange', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract,
      fetch: async () =>
        new Response('token-secret', { headers: { 'content-type': 'application/json' } }),
    });

    const error = await client.getUser
      .call({ path: { id: 'u1' } })
      .catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(HttpResponseParseError);
    expect(inspect(error, { depth: 10 })).not.toContain('token-secret');
    expect((await client.getUser.exchange({ path: { id: 'u1' } })).body).toBe('token-secret');
  });

  it('preserves cancellation while a response body is being read', async () => {
    const controller = new AbortController();
    const reason = new DOMException('Canceled during body read', 'AbortError');
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      const body = new ReadableStream({
        start(stream) {
          controller.signal.addEventListener('abort', () => stream.error(reason), { once: true });
        },
        pull() {
          controller.abort(reason);
        },
      });
      return new Response(body);
    });
    const client = http.client({ baseUrl: 'http://example.test', contract, fetch });
    await expect(client.health.call({ signal: controller.signal })).rejects.toBe(reason);
  });

  it('preserves non-cancellation body read failures without claiming invalid JSON', async () => {
    const reason = new Error('Connection interrupted');
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response(new ReadableStream({ start: (stream) => stream.error(reason) })),
    );
    const client = http.client({ baseUrl: 'http://example.test', contract, fetch });
    await expect(client.health.call()).rejects.toMatchObject({
      name: 'ResponseError',
      cause: reason,
    });
  });
});
