import { describe, expect, it, vi } from 'vitest';
import { http, type HttpStatusError } from 'tinfra/protocols';
import type { GetOperation } from '../../../../../src/protocols/contracts/http/define';
import { contract, paramsSchema, stringSchema, userSchema } from './fixtures';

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

    await expect(client.call('getUser', { id: 'missing' })).rejects.toMatchObject({
      name: 'HttpStatusError',
      response,
    } satisfies Partial<HttpStatusError>);
    expect(response.headers.get('x-request-id')).toBe('req-7');
    expect(await response.text()).toBe('not found');
  });

  it('executes explicitly annotated operations with and without parameters', async () => {
    const user: GetOperation<typeof paramsSchema, typeof userSchema> = {
      method: 'GET',
      path: '/users/:id',
      params: paramsSchema,
      response: userSchema,
    };
    const health: GetOperation<undefined, typeof stringSchema> = {
      method: 'GET',
      path: '/health',
      response: stringSchema,
    };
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
    await expect(client.call('user', { id: 'user-42' })).resolves.toEqual({
      id: 'user-42',
      name: 'Ada',
    });
    await expect(client.call('health')).resolves.toBe('ok');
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

  it('forwards a valid signal whose prototype is not the local AbortSignal prototype', async () => {
    const controller = new AbortController();
    const foreignSignal = new Proxy(controller.signal, {
      getPrototypeOf: () => EventTarget.prototype,
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
      expect(init?.signal).toBe(foreignSignal);
      return Response.json('ok');
    });
    const client = http.client({ baseUrl: 'http://example.test', contract, fetch });
    await expect(client.call('health', { signal: foreignSignal })).resolves.toBe('ok');
  });

  it('supports operations without path parameters', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract,
      fetch: async () => Response.json('ok'),
    });

    expect(await client.call('health')).toBe('ok');
  });
});
