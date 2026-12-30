import { describe, expect, it, vi } from 'vitest';
import { http, HttpResponseParseError, type HttpValidationError } from 'tinfra/protocols';
import { contract } from './fixtures';

describe('HTTP client', () => {
  it('encodes path parameters and rejects invalid values before transport', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ id: 'u1', name: 'Ada' }),
    );
    const client = http.client({ baseUrl: 'http://example.test/api/', contract, fetch });
    const user = await client.call('getUser', { id: 'u/1' });
    expect(user).toEqual({ id: 'u1', name: 'Ada' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toEqual(new URL('http://example.test/api/users/u%2F1'));
    await expect(client.call('getUser', { id: '' })).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'request',
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('resolves a base path consistently with or without a trailing slash', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json('ok'));
    for (const baseUrl of ['http://example.test/api', 'http://example.test/api/']) {
      const client = http.client({ baseUrl, contract, fetch });
      await client.call('health');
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

    await expect(client.call('getUser', { id: 'u1' })).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'response',
    } satisfies Partial<HttpValidationError>);
  });

  it('retains invalid JSON bodies for parse-error inspection', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract,
      fetch: async () => new Response('not json'),
    });

    try {
      await client.call('getUser', { id: 'u1' });
      throw new Error('Expected invalid JSON to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpResponseParseError);
      if (!(error instanceof HttpResponseParseError)) throw error;
      expect(await error.response.text()).toBe('not json');
    }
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
    await expect(client.call('health', { signal: controller.signal })).rejects.toBe(reason);
  });

  it('preserves non-cancellation body read failures without claiming invalid JSON', async () => {
    const reason = new Error('Connection interrupted');
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response(new ReadableStream({ start: (stream) => stream.error(reason) })),
    );
    const client = http.client({ baseUrl: 'http://example.test', contract, fetch });
    await expect(client.call('health')).rejects.toBe(reason);
  });
});
