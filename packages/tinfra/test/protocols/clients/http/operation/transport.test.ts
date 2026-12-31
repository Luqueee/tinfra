import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createOperationClient,
  operationTransport,
  scopeOperationClient,
} from '../../../../../src/protocols/clients/http/client';
import { defineOperations } from '../../../../../src/protocols/contracts/http';
import { peer, reply, schema, type Peer } from './fixtures';

const text = schema<string>((value) => (typeof value === 'string' ? value : undefined));
const contract = defineOperations({
  fast: { method: 'GET', path: '/fast', responses: { 200: text } },
  slow: { method: 'GET', path: '/slow', responses: { 200: text } },
  stalled: { method: 'GET', path: '/stalled', responses: { 200: text } },
  moved: { method: 'GET', path: '/moved', responses: { 200: text } },
  drop: { method: 'GET', path: '/drop', responses: { 200: text } },
  elsewhere: { method: 'GET', path: 'https://elsewhere.invalid/x', responses: { 200: text } },
});

let server: Peer;
let other: Peer;
beforeAll(async () => {
  other = await peer((_request, response) => reply(response, 200, '"other"'));
  server = await peer((request, response) => {
    if (request.url === '/slow') return;
    if (request.url === '/stalled') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.write('"par');
      return;
    }
    if (request.url === '/moved') {
      response.writeHead(302, { location: other.url });
      response.end();
      return;
    }
    if (request.url === '/drop') {
      request.socket.destroy();
      return;
    }
    reply(response, request.url === '/fast' ? 200 : 418, '"ok"');
  });
});
afterAll(() => Promise.all([server.close(), other.close()]));

const connect = () =>
  createOperationClient({
    baseUrl: server.url,
    contract,
    credentials: { type: 'bearer', token: 'secret-token' },
  });

it('sends credentials and refuses to take them to a redirect or another origin', async () => {
  const api = connect();
  await api.fast.call();
  expect(server.requests.at(-1)?.headers.authorization).toBe('Bearer secret-token');
  await expect(api.moved.call()).rejects.toThrow();
  await expect(api.elsewhere.call()).rejects.toThrow('must remain on the configured origin');
  const raw = operationTransport(api);
  await expect(raw.request(other.url)).rejects.toThrow('must remain on the configured origin');
  await expect(raw.get('/moved')).rejects.toThrow();
  await expect(raw.request('/fast', { headers: { authorization: 'mine' } })).rejects.toThrow(
    'Authorization header already set',
  );
  expect(other.requests).toEqual([]);
});

it('sends free requests through the same connection without reading the contract', async () => {
  const raw = operationTransport(connect());
  const response = await raw.request('/orders', { method: 'POST', body: '{broken' });
  expect(response.status).toBe(418);
  expect(server.requests.at(-1)).toMatchObject({
    body: '{broken',
    headers: { authorization: 'Bearer secret-token' },
  });
  const bare = createOperationClient({ baseUrl: server.url });
  expect((await bare.get('/fast')).status).toBe(200);
});

it('ends only the call whose signal aborts or whose time runs out', async () => {
  const api = connect();
  const controller = new AbortController();
  const reason = new Error('stop this one');
  const expired = { name: 'TransportError', code: 'timeout', cause: { name: 'TimeoutError' } };
  // Every rejection gets its handler at once: one may come before another is awaited.
  const aborted = expect(api.slow.call({ signal: controller.signal })).rejects.toBe(reason);
  const timed = expect(api.slow.call({ timeoutMs: 200 })).rejects.toMatchObject(expired);
  const sibling = api.fast.call();
  controller.abort(reason);
  expect(await sibling).toBe('ok');
  await Promise.all([aborted, timed]);
  // Once the status arrived, the deadline is no transport failure any more.
  await expect(api.stalled.result({ timeoutMs: 100 })).rejects.toMatchObject({
    name: 'TimeoutError',
  });
  await expect(operationTransport(api).get('/slow', { timeoutMs: 50 })).rejects.toMatchObject(
    expired,
  );
});

it('sends nothing for an aborted signal and never retries', async () => {
  const api = connect();
  const sent = server.requests.length;
  const signal = AbortSignal.abort(new Error('already over'));
  await expect(api.fast.call({ signal })).rejects.toThrow('already over');
  await expect(operationTransport(api).get('/fast', { signal })).rejects.toThrow('already over');
  expect(server.requests.length).toBe(sent);
  await expect(api.drop.call()).rejects.toThrow();
  expect(server.requests.length).toBe(sent + 1);
});

it('ends a pending schema when the call is cancelled', async () => {
  const api = createOperationClient({
    baseUrl: server.url,
    contract: {
      fast: {
        method: 'GET',
        path: '/fast',
        responses: {
          200: {
            '~standard': {
              version: 1,
              vendor: 'tinfra-test',
              validate: () => new Promise<never>(() => undefined),
            },
          },
        },
      },
    },
  });
  await expect(api.fast.call({ timeoutMs: 100 })).rejects.toMatchObject({ name: 'TimeoutError' });
});

it('ends every call of a scoped view with its owner and leaves the client working', async () => {
  const api = connect();
  const owner = new AbortController();
  const view = scopeOperationClient(api, owner.signal);
  const pending = expect(view.slow.call()).rejects.toThrow('test ended');
  const free = expect(operationTransport(view).get('/slow')).rejects.toThrow('test ended');
  owner.abort(new Error('test ended'));
  await Promise.all([pending, free]);
  await expect(view.fast.call()).rejects.toThrow('test ended');
  expect(await api.fast.call()).toBe('ok');
});
