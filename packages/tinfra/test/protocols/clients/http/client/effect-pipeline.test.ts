import { describe, expect, it, vi } from 'vitest';
import { http } from '../../../../../src/protocols/clients/http';
import { contract, paramsSchema, stringSchema } from './fixtures';

describe('HTTP execution failures', () => {
  it('preserves transport rejection identity for every operation API', async () => {
    const reason = { message: 'transport failed' };
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw reason;
    });
    const client = http.client({ baseUrl: 'http://example.test', contract, fetch });

    await expect(client.health.call()).rejects.toBe(reason);
    await expect(client.health.result()).rejects.toBe(reason);
    await expect(client.health.exchange()).rejects.toBe(reason);
  });

  it('preserves request and response schema rejection identity', async () => {
    const reason = new Error('schema failed');
    const failingSchema = {
      '~standard': {
        ...stringSchema['~standard'],
        validate: async () => {
          throw reason;
        },
      },
    };
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json('ok'));
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: http.define({
        request: {
          method: 'GET',
          path: '/{id}',
          input: {
            path: {
              '~standard': {
                ...paramsSchema['~standard'],
                validate: async () => {
                  throw reason;
                },
              },
            },
          },
          responses: { 200: stringSchema },
        },
        response: { method: 'GET', path: '/', responses: { 200: failingSchema } },
      }),
      fetch,
    });

    await expect(client.request.call({ path: { id: 'one' } })).rejects.toBe(reason);
    expect(fetch).not.toHaveBeenCalled();
    await expect(client.response.call()).rejects.toMatchObject({
      name: 'ResponseError',
      cause: reason,
    });
    await expect(client.response.result()).rejects.toMatchObject({
      name: 'ResponseError',
      cause: reason,
    });
    await expect(client.response.exchange()).rejects.toMatchObject({
      name: 'ResponseError',
      cause: reason,
    });
  });

  it('forwards the exact signal and preserves the transport abort reason', async () => {
    const controller = new AbortController();
    const reason = new DOMException('Canceled', 'AbortError');
    const fetch = vi.fn<typeof globalThis.fetch>((_url, init) => {
      expect(init?.signal).toBe(controller.signal);
      return new Promise<Response>((_resolve, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {
          once: true,
        });
        controller.abort(reason);
      });
    });
    const client = http.client({ baseUrl: 'http://example.test', contract, fetch });
    const pending = client.health.exchange({ signal: controller.signal });
    await expect(pending).rejects.toBe(reason);
  });
});
