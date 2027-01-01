import { describe, expect, it, vi } from 'vitest';
import { http, type HttpStatusError } from 'tinfra/protocols';
import { contract } from './fixtures';

describe('HTTP client operation and request options', () => {
  it('preserves non-success responses for explicit negative-path inspection', async () => {
    const response = new Response('not found', {
      status: 404,
      headers: { 'x-request-id': 'req-7' },
    });
    const client = http.client({
      baseUrl: 'http://example.test',
      contract,
      fetch: async () => response,
    });

    await expect(client.getUser.call({ path: { id: 'missing' } })).rejects.toMatchObject({
      name: 'HttpStatusError',
      response,
    } satisfies Partial<HttpStatusError>);
    expect(response.headers.get('x-request-id')).toBe('req-7');
    expect(await response.text()).toBe('not found');
  });

  it('executes separately declared operations with and without parameters', async () => {
    const { getUser: user, health } = contract;
    const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
      (url instanceof Request ? url.url : url.toString()).endsWith('/health')
        ? Response.json('ok')
        : Response.json({ id: 'user-42', name: 'Ada' }),
    );
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: { user, health },
      fetch,
    });
    await expect(client.user.call({ path: { id: 'user-42' } })).resolves.toEqual({
      id: 'user-42',
      name: 'Ada',
    });
    await expect(client.health.call()).resolves.toBe('ok');
  });

  it('exposes unvalidated raw responses and forwards cancellation', async () => {
    const controller = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>(async (_input, init) => {
      expect(init?.signal).toBe(controller.signal);
      return new Response('raw', { status: 202 });
    });
    const client = http.client({ baseUrl: 'http://example.test', fetch });
    const response = await client.get('/raw', { signal: controller.signal });

    expect(response.status).toBe(202);
    expect(await response.text()).toBe('raw');
  });

  it('forwards a signal of another AbortSignal implementation unchanged', async () => {
    const foreignSignal = Object.assign(new EventTarget(), {
      aborted: false,
      reason: undefined,
      onabort: null,
      throwIfAborted: () => {},
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
      expect(init?.signal).toBe(foreignSignal);
      return Response.json('ok');
    });
    const client = http.client({ baseUrl: 'http://example.test', contract, fetch });
    expect(await client.health.call({ signal: foreignSignal })).toBe('ok');
  });

  it('supports operations without path parameters', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract,
      fetch: async () => Response.json('ok'),
    });

    expect(await client.health.call()).toBe('ok');
  });
});
