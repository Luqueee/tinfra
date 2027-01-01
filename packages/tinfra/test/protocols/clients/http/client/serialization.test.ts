import { describe, expect, it, vi } from 'vitest';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { http } from 'tinfra/protocols';
import { stringSchema } from './fixtures';

const path: StandardSchemaV1<{ id: string }, { id: string }> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    async validate(value) {
      if (
        typeof value !== 'object' ||
        value === null ||
        !('id' in value) ||
        typeof value.id !== 'string'
      )
        return { issues: [{ message: 'id required' }] };
      return { value: { id: value.id.toUpperCase() } };
    },
  },
};
const query: StandardSchemaV1<
  { tags: string[]; active: boolean },
  { tags: string[]; active: boolean }
> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate(value) {
      if (
        typeof value !== 'object' ||
        value === null ||
        !('tags' in value) ||
        !Array.isArray(value.tags) ||
        !value.tags.every((v: unknown) => typeof v === 'string') ||
        !('active' in value) ||
        typeof value.active !== 'boolean'
      )
        return { issues: [{ message: 'invalid query' }] };
      return { value: { tags: value.tags, active: value.active } };
    },
  },
};
const body: StandardSchemaV1<boolean, boolean> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate(value) {
      return typeof value === 'boolean' ? { value } : { issues: [{ message: 'boolean required' }] };
    },
  },
};

const wire: StandardSchemaV1<unknown, unknown> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate(value) {
      return { value };
    },
  },
};

describe('structured HTTP operations', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'serializes transformed locations for %s',
    async (method) => {
      const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 }));
      const contract = http.define({
        edit: {
          method,
          path: '/items/{id}',
          input: { path, query, body },
          responses: { 204: undefined },
        },
      });
      const client = http.client({ baseUrl: 'https://example.test/api', contract, fetch });
      expect(
        await client.edit.call({
          path: { id: 'a/b' },
          query: { tags: ['a b', 'x/y'], active: false },
          body: false,
        }),
      ).toBeUndefined();
      const [url, init] = fetch.mock.calls[0] ?? [];
      expect(url).toEqual(
        new URL('https://example.test/api/items/A%2FB?tags=a%20b&tags=x%2Fy&active=false'),
      );
      expect(init?.method).toBe(method);
      expect(init?.body).toBe('false');
      expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    },
  );

  it('refuses redirects when credentials are configured', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json('ok'));
    const client = http.client({
      baseUrl: 'https://example.test',
      contract: http.define({
        read: { method: 'GET', path: '/x', responses: { 200: stringSchema } },
      }),
      credentials: { type: 'bearer', token: 'secret' },
      fetch,
    });
    await client.read.call();
    expect(fetch.mock.calls[0]?.[1]?.redirect).toBe('error');
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer secret',
    );
  });

  it('rejects query API keys before any network request', () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const credentials = {
      type: 'api-key' as const,
      in: 'header' as const,
      name: 'key',
      value: 'secret',
    };
    Reflect.set(credentials, 'in', 'query');
    expect(() => http.client({ baseUrl: 'https://example.test', credentials, fetch })).toThrow(
      'Only header API key credentials are supported',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends header API keys without exposing them in the URL or following redirects', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json('ok'));
    const client = http.client({
      baseUrl: 'https://example.test',
      credentials: { type: 'api-key', in: 'header', name: 'x-api-key', value: 'secret' },
      fetch,
    });
    await client.get('/x');
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toEqual(new URL('https://example.test/x'));
    expect(new Headers(init?.headers).get('x-api-key')).toBe('secret');
    expect(init?.redirect).toBe('error');
  });
});

const jsonType = { 'content-type': 'application/json' };

describe('HTTP JSON response serialization', () => {
  it.each([
    ['1000000000000000', 1000000000000000],
    ['9007199254740991', Number.MAX_SAFE_INTEGER],
    ['-9007199254740991', Number.MIN_SAFE_INTEGER],
    ['0.1', 0.1],
  ])('accepts supported JSON number %s', async (json, expected) => {
    const client = http.client({
      baseUrl: 'https://example.test',
      contract: http.define({ read: { method: 'GET', path: '/x', responses: { 200: wire } } }),
      fetch: async () => new Response(json, { headers: jsonType }),
    });
    expect(await client.read.call()).toBe(expected);
  });

  it.each([
    '9007199254740992',
    '-9007199254740992',
    '9007199254740993',
    '9007199254740991.1',
    '9e16',
    '-9e16',
  ])('rejects JSON number %s that exceeds supported precision', async (json) => {
    const client = http.client({
      baseUrl: 'https://example.test',
      contract: http.define({ read: { method: 'GET', path: '/x', responses: { 200: wire } } }),
      fetch: async () => new Response(json, { headers: jsonType }),
    });
    await expect(client.read.call()).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'response',
    });
  });
  it('preserves JSON null and zero and handles case-insensitive headers', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 }));
    const client = http.client({
      baseUrl: 'https://example.test',
      fetch,
      contract: http.define({
        send: {
          method: 'POST',
          path: '/',
          input: { body: wire, headers: wire },
          responses: { 204: undefined },
        },
      }),
    });
    await client.send.call({ body: null, headers: { 'X-Test': 'one' } });
    await client.send.call({ body: 0, headers: { 'x-test': 'two' } });
    expect(fetch.mock.calls.map(([, init]) => init?.body)).toEqual(['null', '0']);
    expect(fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get('X-TEST'))).toEqual([
      'one',
      'two',
    ]);
  });

  it('bounds response bodies and accepts ordinary floating-point values', async () => {
    const contract = http.define({ read: { method: 'GET', path: '/', responses: { 200: wire } } });
    const client = http.client({
      baseUrl: 'https://example.test',
      contract,
      fetch: async () => new Response(' '.repeat(1048577), { headers: jsonType }),
    });
    await expect(client.read.call()).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'response',
    });
    const decimal = http.client({
      baseUrl: 'https://example.test',
      contract,
      fetch: async () => new Response('0.1', { headers: jsonType }),
    });
    expect(await decimal.read.call()).toBe(0.1);
  });
});
