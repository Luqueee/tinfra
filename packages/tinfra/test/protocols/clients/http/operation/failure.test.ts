import { TinfraError as InstalledError } from 'tinfra';
import { HttpValidationError as InstalledValidationError } from 'tinfra/protocols';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createOperationClient,
  operationTransport,
  scopeOperationClient,
} from '../../../../../src/protocols/clients/http/client';
import { HttpValidationError } from '../../../../../src/protocols/clients/http/validation';
import { defineOperations } from '../../../../../src/protocols/contracts/http';
import { field, peer, reply, schema, type Peer } from './fixtures';

const text = schema<string>((value) => (typeof value === 'string' ? value : undefined));
const contract = defineOperations({
  read: {
    method: 'GET',
    path: '/{status}/{body}',
    input: { path: schema<{ status: number; body: string }>(Object) },
    responses: { 200: text, 404: text, 409: text, 500: text, 503: text },
  },
  order: {
    method: 'POST',
    path: '/orders',
    input: { headers: schema<Record<string, string>>(Object), body: schema<object>(Object) },
    responses: { 201: text, 400: text, 422: text },
  },
});

let server: Peer;
beforeAll(async () => {
  server = await peer((request, response, body) => {
    if (request.url === '/orders') {
      if (request.headers['idempotency-key'] === undefined)
        return reply(response, 400, '"missing key"');
      try {
        JSON.parse(body);
      } catch {
        return reply(response, 422, '"invalid JSON"');
      }
      return reply(response, 201, '"created"');
    }
    const [, status, kind] = (request.url ?? '').split('/');
    reply(response, Number(status), kind === 'good' ? '"ok"' : kind === 'wrong' ? '7' : '{');
  });
});
afterAll(() => server.close());

const api = () => createOperationClient({ baseUrl: server.url, contract });
const at = (status: number, body: string) => ({ path: { status, body } });
const thrown = (call: Promise<unknown>): Promise<unknown> =>
  call.then(
    () => expect.unreachable(),
    (error: unknown) => error,
  );
const outcomeOf = (value: unknown) => field(value, '~outcome');

const ignore = () => undefined;

const given = (timeoutMs?: number, signal?: AbortSignal) => ({
  ...(timeoutMs === undefined ? {} : { timeoutMs }),
  ...(signal === undefined ? {} : { signal }),
});

/** Both clients over a fetch that never reaches the network. */
function faked(fetch: typeof globalThis.fetch) {
  const client = createOperationClient({ baseUrl: 'http://api.test', contract, fetch });
  return [
    (timeoutMs?: number, signal?: AbortSignal) =>
      client.read.call(at(200, 'good'), given(timeoutMs, signal)),
    (timeoutMs?: number, signal?: AbortSignal) =>
      operationTransport(client).get('/x', given(timeoutMs, signal)),
  ];
}

const coded = (code: string) => Object.assign(new Error('native'), { code });

describe('a request with no response', () => {
  it.each([
    ['ECONNREFUSED', 'connection_refused', 'connect'],
    ['ECONNRESET', 'connection_lost', 'before_response'],
    ['UND_ERR_SOCKET', 'connection_lost', 'before_response'],
    ['ENOTFOUND', 'dns', 'dns'],
    ['EAI_AGAIN', 'dns', 'dns'],
    ['ETIMEDOUT', 'timeout', 'before_response'],
    ['UND_ERR_CONNECT_TIMEOUT', 'timeout', 'connect'],
    ['UND_ERR_HEADERS_TIMEOUT', 'timeout', 'before_response'],
  ])('tells %s as %s, as Node and as Bun report it', async (native, code, phase) => {
    const node = new TypeError('fetch failed', { cause: coded(native) });
    const bun = Object.assign(new TypeError('native'), { code: native });
    for (const cause of [node, bun])
      for (const call of faked(async () => Promise.reject(cause))) {
        const error = await thrown(call());
        // Also for the copy of Tinfra that another package installed.
        expect(InstalledError.is(error)).toBe(true);
        expect(error).toMatchObject({ name: 'TransportError', code, phase });
        expect(field(error, 'cause')).toBe(cause);
        expect(outcomeOf(error)).toEqual({ kind: 'transport', code, label: `transport ${code}` });
      }
  });

  it.each([
    ['a bare TypeError', new TypeError('fetch failed')],
    ['a code of no network failure', new TypeError('x', { cause: coded('constructor') })],
    ['an error of the author with a network code', coded('ECONNREFUSED')],
    ['a wrapped error of the author', new Error('x', { cause: coded('ECONNRESET') })],
    ['a thrown string', 'ECONNREFUSED'],
  ])('leaves %s as it was thrown', async (_name, cause) => {
    for (const call of faked(async () => Promise.reject(cause))) {
      const error = await thrown(call());
      expect(error).toBe(cause);
      expect(outcomeOf(error)).toBeUndefined();
    }
  });

  it('stops waiting for a fetch that ignores its signal, without sending again', async () => {
    let requests = 0;
    let onSend: () => void = ignore;
    const calls = faked(() => {
      requests += 1;
      onSend();
      return new Promise<Response>(() => undefined);
    });
    for (const call of calls) {
      expect(await thrown(call(20))).toMatchObject({ name: 'TransportError', code: 'timeout' });
      const controller = new AbortController();
      const reason = new Error('stopped');
      onSend = () => controller.abort(reason);
      expect(await thrown(call(60_000, controller.signal))).toBe(reason);
      onSend = ignore;
      expect(outcomeOf(reason)).toBeUndefined();
    }
    expect(requests).toBe(4);
  });

  it('keeps the reason of an owner, also one that is itself a timeout', async () => {
    const client = createOperationClient({
      baseUrl: 'http://api.test',
      contract,
      fetch: () => new Promise<Response>(() => undefined),
    });
    const owner = AbortSignal.timeout(20);
    const view = scopeOperationClient(client, owner);
    const error = await thrown(view.read.call(at(200, 'good'), { timeoutMs: 60_000 }));
    expect(error).toBe(owner.reason);
    expect(outcomeOf(error)).toBeUndefined();
  });
});

it('claims no network failure for a deadline that ran out before anything was sent', async () => {
  let requests = 0;
  let release: () => void = ignore;
  const held = new Promise<void>((resolve) => (release = resolve));
  const slow = {
    '~standard': {
      version: 1 as const,
      vendor: 'tinfra-test',
      validate: async () => (await held, { value: {} }),
    },
  };
  const client = createOperationClient({
    baseUrl: 'http://api.test',
    contract: {
      order: {
        method: 'POST',
        path: '/orders',
        input: { body: slow },
        responses: { 201: text },
      },
    },
    fetch: () => {
      requests += 1;
      return new Promise<Response>(ignore);
    },
  });
  const error = await thrown(client.order.call({ body: {} }, { timeoutMs: 20 }));
  expect(error).toMatchObject({ name: 'TimeoutError' });
  expect(outcomeOf(error)).toBeUndefined();
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(requests).toBe(0);
});

const crashed = (status: number, failedDependency: boolean) => ({
  kind: 'crashed',
  failedDependency,
  label: `HTTP ${status}`,
});
const unclassified = (status: number) => ({ kind: 'unclassified', label: `HTTP ${status}` });

describe('a response that breaks its contract', () => {
  it.each([
    [200, 'wrong', unclassified(200)],
    [200, 'broken', unclassified(200)],
    [409, 'wrong', unclassified(409)],
    [404, 'broken', unclassified(404)],
    [503, 'wrong', crashed(503, true)],
    [500, 'broken', crashed(500, false)],
    // Undeclared statuses: a successful one claims nothing either.
    [202, 'good', unclassified(202)],
  ])('is no success and no refusal: %i %s', async (status, body, outcome) => {
    for (const call of [api().read.call, api().read.result])
      expect(outcomeOf(await thrown(call(at(status, body))))).toEqual(outcome);
    const evidence = await api().read.exchange(at(status, body));
    expect(outcomeOf(evidence)).toEqual(outcome);
    expect(evidence.response.status).toBe(status);
    expect(
      outcomeOf(evidence.responseValidation.ok ? 0 : evidence.responseValidation.error),
    ).toEqual(outcome);
  });

  it.each([
    [200, 'good'],
    [409, 'good'],
    [418, 'good'],
  ])('leaves a status that already says how it ended: %i', async (status, body) => {
    const evidence = await api().read.exchange(at(status, body));
    expect(outcomeOf(evidence)).toBeUndefined();
    const error = evidence.responseValidation.ok ? undefined : evidence.responseValidation.error;
    expect(outcomeOf(error)).toBeUndefined();
  });
});

const unreadable = () => {
  throw new Error('trap');
};
const trapped = (name: string) =>
  Object.defineProperty(new TypeError('foreign'), name, { get: unreadable });

describe('a thrown value that cannot be read', () => {
  it.each([
    ['a code getter that throws', trapped('code')],
    ['a cause getter that throws', trapped('cause')],
    ['a proxy that cannot be typed', new Proxy(new TypeError('x'), { getPrototypeOf: unreadable })],
    ['a proxy that cannot be listed', new Proxy(new TypeError('x'), { has: unreadable })],
  ])('is what the call fails with: %s', async (_name, cause) => {
    for (const call of faked(async () => Promise.reject(cause)))
      expect((await thrown(call())) === cause).toBe(true);
  });
});

/** A client whose response bodies all fail with `error`; the path of a call picks its status. */
function failingBody(error: unknown) {
  return createOperationClient({
    baseUrl: 'http://api.test',
    contract,
    fetch: async (url) =>
      new Response(new ReadableStream({ pull: (controller) => controller.error(error) }), {
        status: Number(new URL(url instanceof Request ? url.url : url).pathname.split('/')[1]),
      }),
  });
}

describe('a body that fails with a foreign value', () => {
  it.each([
    ['one error for two responses', new TypeError('terminated')],
    ['a frozen error', Object.freeze(new Error('frozen'))],
    [
      'an error that takes no property',
      new Proxy(new Error('closed'), { defineProperty: unreadable }),
    ],
    ['a proxy that cannot be typed', new Proxy(new Error('x'), { getPrototypeOf: unreadable })],
    ['no object at all', 'torn'],
  ])('keeps the status of each response: %s', async (_name, cause) => {
    const client = failingBody(cause);
    const first = await thrown(client.read.call(at(200, 'good')));
    const second = await thrown(client.read.result(at(503, 'good')));
    expect([outcomeOf(first), outcomeOf(second)]).toEqual([unclassified(200), crashed(503, true)]);
    for (const error of [first, second]) {
      expect(InstalledError.is(error)).toBe(true);
      expect(error).toMatchObject({ name: 'ResponseError', code: 'http_response' });
      expect(field(error, 'cause') === cause).toBe(true);
    }
  });

  it.each([
    ['shared', new HttpValidationError('response', [{ message: 'mine' }])],
    ['frozen', Object.freeze(new HttpValidationError('response', [{ message: 'mine' }]))],
  ])('gives each response its own error of the client class when one is %s', async (_n, cause) => {
    const client = failingBody(cause);
    const statuses = [200, 503];
    const errors = [];
    for (const status of statuses) {
      const { responseValidation } = await client.read.exchange(at(status, 'good'));
      errors.push(responseValidation.ok ? undefined : responseValidation.error);
    }
    expect(errors.map(outcomeOf)).toEqual([unclassified(200), crashed(503, true)]);
    for (const error of errors) {
      expect(error).toBeInstanceOf(HttpValidationError);
      expect(field(error, 'issues')).toEqual([{ message: 'mine' }]);
    }
  });
});

it('reads a failure of another installed copy as its own class', async () => {
  const cause = new InstalledValidationError('response', [{ message: 'theirs' }]);
  const { responseValidation } = await failingBody(cause).read.exchange(at(200, 'good'));
  expect(responseValidation.ok ? undefined : responseValidation.error).toBe(cause);
  expect(outcomeOf(cause)).toEqual(unclassified(200));
});

it('delivers invalid JSON bytes with a valid key, apart from a missing key', async () => {
  const raw = operationTransport(api());
  const post = (headers: Record<string, string>) =>
    raw.request('/orders', { method: 'POST', body: '{broken', headers });
  const json = { 'content-type': 'application/json' };
  const sent = server.requests.length;
  const invalid = await post({ ...json, 'idempotency-key': 'order-1' });
  expect([invalid.status, await invalid.json()]).toEqual([422, 'invalid JSON']);
  expect(server.requests.at(-1)).toMatchObject({
    body: '{broken',
    headers: { 'idempotency-key': 'order-1', ...json },
  });
  const missing = await post(json);
  expect([missing.status, await missing.json()]).toEqual([400, 'missing key']);
  expect(server.requests.length).toBe(sent + 2);
  const evidence = await api().order.exchange({
    headers: { 'idempotency-key': 'order-2' },
    body: {},
  });
  expect(evidence.body).toBe('"created"');
});
