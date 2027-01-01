import { describe, expect, it, vi } from 'vitest';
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

  it('returns declared failures and exposes their data on convenience errors', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: declared,
      fetch: async () => Response.json('missing', { status: 404 }),
    });
    expect(await client.user.result({ path: { id: 'missing' } })).toMatchObject({
      ok: false,
      status: 404,
      data: 'missing',
    });
    await expect(client.user.call({ path: { id: 'missing' } })).rejects.toMatchObject({
      name: 'HttpStatusError',
      data: 'missing',
    });
  });

  it('rejects undeclared statuses and malformed declared failures', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: declared,
      fetch: async () => Response.json({ unexpected: true }, { status: 404 }),
    });
    await expect(client.user.result({ path: { id: 'u' } })).rejects.toMatchObject({
      name: 'HttpValidationError',
      phase: 'response',
    });
    const other = http.client({
      baseUrl: 'http://example.test',
      contract: declared,
      fetch: async () => Response.json('unavailable', { status: 503 }),
    });
    await expect(other.user.result({ path: { id: 'u' } })).rejects.toMatchObject({
      name: 'HttpStatusError',
      response: { status: 503 },
    });
  });

  it('reports raw validation and preserves bounded body text', async () => {
    const client = http.client({
      baseUrl: 'http://example.test',
      contract: declared,
      fetch: async () =>
        new Response('bad json', { headers: { 'content-type': 'application/json' } }),
    });
    const outcome = await client.user.exchange({ path: { id: 'u' } });
    expect(outcome.requestValidation).toBe('valid');
    expect(outcome.responseValidation).toMatchObject({
      ok: false,
      error: { name: 'HttpResponseParseError' },
    });
    expect(outcome.response.bodyUsed).toBe(true);
    expect(outcome.body).toBe('bad json');
  });

  it('sends the original request when validation is explicitly skipped', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json('missing', { status: 404 }),
    );
    const client = http.client({ baseUrl: 'http://example.test', contract: declared, fetch });
    const outcome = await client.user.exchange({ path: { id: '' } }, { validateRequest: false });
    expect(outcome.requestValidation).toBe('skipped');
    expect(fetch.mock.calls[0]?.[0]).toEqual(new URL('http://example.test/users/'));
    expect(outcome.responseValidation).toMatchObject({ ok: true, data: 'missing' });
  });
});
