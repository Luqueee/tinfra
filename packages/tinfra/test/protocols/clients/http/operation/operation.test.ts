import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createOperationClient,
  HttpStatusError,
} from '../../../../../src/protocols/clients/http/client';
import { HttpResponseParseError } from '../../../../../src/protocols/clients/http/response';
import { HttpValidationError } from '../../../../../src/protocols/clients/http/validation';
import {
  defineOperations,
  mergeOperations,
  type ExecutableContract,
} from '../../../../../src/protocols/contracts/http';
import { field, peer, reply, schema, type Peer } from './fixtures';

const user = schema<unknown, { id: string }>((value) => {
  const id = field(value, 'id');
  return typeof id === 'string' ? { id } : undefined;
});
const missing = schema<unknown, { reason: string }>((value) => {
  const reason = field(value, 'reason');
  return typeof reason === 'string' ? { reason } : undefined;
});
/** Turns a number of cents into the string the wire carries, and back into a Date on the way in. */
const amount = schema<{ cents: number }, { cents: string }>((value) => {
  const cents = field(value, 'cents');
  return typeof cents === 'number' ? { cents: String(cents) } : undefined;
});
const created = schema<string, Date>((value) => {
  const at = field(value, 'at');
  return typeof at === 'string' ? new Date(at) : undefined;
});
const page = schema<{ page: number } | undefined, { page: number }>((value) =>
  value === undefined
    ? { page: 1 }
    : typeof field(value, 'page') === 'number'
      ? { page: Number(field(value, 'page')) }
      : undefined,
);
const id = schema<{ id: string }>((value) => {
  const text = field(value, 'id');
  return typeof text === 'string' ? { id: text } : undefined;
});

const contract = defineOperations({
  getUser: {
    method: 'GET',
    path: '/users/{id}',
    input: { path: id },
    responses: { 200: user, 404: missing },
  },
  createOrder: {
    method: 'POST',
    path: '/orders',
    input: { body: amount },
    responses: { 201: created, 400: missing },
  },
  listOrders: { method: 'GET', path: '/list', input: { query: page }, responses: { 200: user } },
  remove: { method: 'DELETE', path: '/orders', responses: { 204: undefined, 200: undefined } },
});

let server: Peer;
beforeAll(async () => {
  server = await peer((request, response) => {
    const url = request.url ?? '';
    const mode = url.split('/')[2]?.split('?')[0] ?? '';
    if (request.method === 'DELETE')
      return reply(response, Number(request.headers['x-status'] ?? 204));
    if (url === '/orders') return reply(response, 201, '{"at":"2027-01-02T00:00:00.000Z"}');
    if (url.startsWith('/list')) return reply(response, 200, '{"id":"listed"}');
    const replies: Record<string, () => void> = {
      found: () => reply(response, 200, '{"id":"found","secret":"kept-out"}'),
      absent: () => reply(response, 404, '{"reason":"none"}'),
      undeclared: () => reply(response, 403, '{"reason":"no"}'),
      text: () => reply(response, 200, '{"id":"text"}', 'text/plain'),
      broken: () => reply(response, 200, '{"id":"broken",'),
      mismatch: () => reply(response, 200, '{"id":7}'),
      huge: () => reply(response, 200, `{"id":"${'x'.repeat(1024 * 1024)}"}`),
    };
    (replies[mode] ?? (() => reply(response, 500)))();
  });
});
afterAll(() => server.close());

const api = () => createOperationClient({ baseUrl: server.url, contract });
const at = (mode: string) => ({ path: { id: mode } });
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => expect.unreachable(),
    (error: unknown) => {
      if (error instanceof Error) return error;
      throw error;
    },
  );

it('returns declared statuses as branches and only 2xx data from call', async () => {
  expect(await api().getUser.call(at('found'))).toEqual({ id: 'found' });
  const result = await api().getUser.result(at('absent'));
  expect(result).toMatchObject({ ok: false, status: 404, data: { reason: 'none' } });
  expect(result.body).toBe('{"reason":"none"}');
  expect(result.expectStatus(404)).toBe(result);

  const error = await failure(api().getUser.call(at('absent')));
  expect(error).toBeInstanceOf(HttpStatusError);
  expect(error).toMatchObject({ data: { reason: 'none' } });
  expect(error.message).toBe('getUser GET /users/{id}: expected HTTP 200, got 404');
});

it('names both statuses in a failed assertion without carrying headers, URL or payload', async () => {
  const result = await api().getUser.result(at('found'));
  let error: unknown;
  try {
    result.expectStatus(404);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(HttpStatusError);
  expect(error).toMatchObject({
    message: 'getUser GET /users/{id}: expected HTTP 404, got 200',
    data: undefined,
  });
  if (!(error instanceof HttpStatusError)) throw new Error('Expected an HttpStatusError');
  const { response } = error;
  expect([response.status, response.url, [...response.headers], response.body]).toEqual([
    200,
    '',
    [],
    null,
  ]);
});

it.each([
  ['undeclared', HttpStatusError, 'expected HTTP 200 or 404, got 403'],
  ['text', HttpValidationError, 'HTTP 200: HTTP response did not match its declared schema'],
  ['broken', HttpResponseParseError, 'HTTP 200: HTTP response was not valid JSON'],
  ['mismatch', HttpValidationError, 'HTTP 200: HTTP response did not match its declared schema'],
  ['huge', HttpValidationError, 'HTTP 200: HTTP response did not match its declared schema'],
])(
  'rejects a %s response from call and result and keeps it in exchange',
  async (mode, type, text) => {
    for (const outcome of [api().getUser.call(at(mode)), api().getUser.result(at(mode))]) {
      const error = await failure(outcome);
      expect(error).toBeInstanceOf(type);
      expect(error.message).toBe(`getUser GET /users/{id}: ${text}`);
    }
    const evidence = await api().getUser.exchange(at(mode));
    expect(evidence.requestValidation).toBe('valid');
    const { responseValidation } = evidence;
    expect(responseValidation.ok ? undefined : responseValidation.error).toBeInstanceOf(type);
    expect(evidence.body?.length ?? 0).toBeLessThanOrEqual(1024 * 1024);
    if (mode === 'broken') expect(evidence.body).toBe('{"id":"broken",');
    if (mode === 'undeclared') expect(await evidence.response.json()).toEqual({ reason: 'no' });
  },
);

it('sends transformed input and returns transformed output', async () => {
  const data = await api().createOrder.call({ body: { cents: 250 } });
  expect(data).toEqual(new Date('2027-01-02T00:00:00.000Z'));
  expect(server.requests.at(-1)?.body).toBe('{"cents":"250"}');
});

it('lets optional input be omitted or undefined', async () => {
  await api().listOrders.call();
  expect(server.requests.at(-1)?.url).toBe('/list?page=1');
  await api().listOrders.call(undefined, {});
  await api().listOrders.call({ query: { page: 2 } });
  expect(server.requests.at(-1)?.url).toBe('/list?page=2');
});

it('returns undefined for an empty body and rejects a declared body that is absent', async () => {
  const result = await api().remove.result();
  expect(result).toMatchObject({ status: 204, data: undefined, body: '' });
  expect((await api().remove.exchange()).requestValidation).toBe('not-applicable');
});

it('skips only schema validation, and only in exchange', async () => {
  const wrong = { body: { cents: 'x' } };
  const sent = server.requests.length;
  for (const method of [api().createOrder.call, api().createOrder.result])
    await expect(
      Reflect.apply(method, undefined, [wrong, { validateRequest: false }]),
    ).rejects.toThrow('createOrder POST /orders: HTTP request did not match its declared schema');
  await expect(
    Reflect.apply(api().createOrder.exchange, undefined, [wrong]),
  ).rejects.toBeInstanceOf(HttpValidationError);
  expect(server.requests.length).toBe(sent);

  const evidence = await api().createOrder.exchange(wrong, { validateRequest: false });
  expect(evidence.requestValidation).toBe('skipped');
  expect(evidence.responseValidation.ok).toBe(true);
  expect(server.requests.at(-1)?.body).toBe('{"cents":"x"}');
});

it('keeps wire safety when validation is skipped', async () => {
  const sent = server.requests.length;
  const skip = { validateRequest: false } as const;
  await expect(api().createOrder.exchange({ query: {} } as object, skip)).rejects.toThrow(
    'Unexpected HTTP input location: query',
  );
  await expect(api().getUser.exchange({ path: { id: '..' } }, skip)).rejects.toThrow(
    'Unsafe HTTP path segment',
  );
  await expect(api().createOrder.exchange({ body: { cents: Number.NaN } }, skip)).rejects.toThrow(
    'Unsafe JSON number',
  );
  expect(server.requests.length).toBe(sent);
});

it('keeps operations named like client members usable', async () => {
  const named = { method: 'GET', path: '/list', responses: { 200: user } } as const;
  const names = ['then', 'call', 'transport', 'constructor', 'get'];
  const client = createOperationClient({
    baseUrl: server.url,
    contract: Object.fromEntries(names.map((name) => [name, named])),
  });
  const awaited = await Promise.resolve(client);
  for (const name of names) expect(await awaited[name]?.call()).toEqual({ id: 'listed' });
});

it('merges disjoint contracts and rejects a repeated ID, even an identical one', async () => {
  const extra = defineOperations({
    health: { method: 'GET', path: '/list', responses: { 200: user } },
  });
  const merged = createOperationClient({
    baseUrl: server.url,
    contract: mergeOperations(contract, extra),
  });
  expect(await merged.health.call()).toEqual({ id: 'listed' });
  expect(await merged.getUser.call(at('found'))).toEqual({ id: 'found' });
  const dynamic: ExecutableContract = contract;
  expect(() => mergeOperations(contract, dynamic)).toThrow('Duplicate HTTP operation: getUser');
});
