import { request } from 'node:http';
import { Schema } from 'effect';
import { expect, it, vi } from 'vitest';
import { askHost, serveRun } from '../../../../../src/runtime/execution/runners/exchange';
import { growingHost } from '../../../../../src/runtime/environment/core/scopes';
import { fixture } from './project';
import { json } from './spawn';

const parts = json(
  Schema.Struct({
    version: Schema.Number,
    port: Schema.Number,
    run: Schema.String,
    token: Schema.String,
  }),
);
const unheld = () => {};

const source = () => ({
  acquire: vi.fn(async () => ({ api: { url: 'private-value' } })),
  onDeath: () => () => {},
  close: vi.fn(async () => {}),
});

interface Sent {
  readonly body?: string;
  readonly token?: string;
  readonly method?: string;
  readonly path?: string;
}

function send(connection: string, sent: Sent = {}) {
  const { port, run, token } = parts(connection);
  const body = sent.body ?? JSON.stringify({ version: 1, run, request: 'r', names: ['api'] });
  return new Promise<{ status: number; text: string }>((done, fail) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port,
        agent: false,
        method: sent.method ?? 'POST',
        path: sent.path ?? '/v1/acquire',
        headers: { authorization: `Bearer ${sent.token ?? token}` },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () => done({ status: response.statusCode ?? 0, text }));
      },
    );
    outgoing.on('error', fail);
    outgoing.end(body);
  });
}

it('refuses malformed and unauthorized requests before anything is acquired', async () => {
  const served = source();
  await using host = await serveRun(served);
  const { run } = parts(host.connection);
  const valid = { version: 1, run, request: 'r', names: ['api'] };
  const refused: [Sent, number][] = [
    [{ token: 'guess' }, 401],
    [{ token: '' }, 401],
    [{ method: 'GET' }, 404],
    [{ path: '/v1/other' }, 404],
    [{ body: 'not json' }, 400],
    [{ body: JSON.stringify({ ...valid, version: 2 }) }, 400],
    [{ body: JSON.stringify({ ...valid, run: 'another' }) }, 400],
    [{ body: JSON.stringify({ ...valid, extra: true }) }, 400],
    [{ body: JSON.stringify({ ...valid, names: 'api' }) }, 400],
    [{ body: JSON.stringify({ ...valid, names: ['a'.repeat(70_000)] }) }, 413],
  ];
  for (const [sent, status] of refused)
    expect(await send(host.connection, sent)).toEqual({ status, text: '' });
  expect(served.acquire).not.toHaveBeenCalled();
});

it('expires the token when the run starts closing', async () => {
  let release = unheld;
  const served = {
    ...source(),
    close: () => new Promise<void>((done) => (release = done)),
  };
  const first = await serveRun(served);
  const closing = first.close();
  try {
    expect(await send(first.connection)).toEqual({ status: 401, text: '' });
  } finally {
    release();
    await closing;
  }
  await expect(askHost(first.connection, ['api'])).rejects.toThrow('not reachable');

  // The token of one run opens nothing in another, also on a port that it knows.
  const next = source();
  await using second = await serveRun(next);
  const { port, run } = parts(second.connection);
  const stale = JSON.stringify({ ...parts(first.connection), port, run });
  await expect(askHost(stale, ['api'])).rejects.toThrow('refused');
  expect(next.acquire).not.toHaveBeenCalled();
});

it('serves only the selection, and refuses the rest without telling any value', async () => {
  const { state } = fixture('unused');
  await using host = await serveRun(growingHost(state, []));
  const { token } = parts(host.connection);
  const refusals = [
    [['secret'], 'missing_resource'],
    [['nothing'], 'unknown_binding'],
  ] as const;
  for (const [names, code] of refusals) {
    const error: unknown = await askHost(host.connection, names).catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ code });
    expect(String(error)).not.toContain('private-value');
    expect(String(error)).not.toContain(token);
  }
});

const valid = { version: 1, port: 1, run: 'r', token: 'do-not-print' };

it.each([
  ['a missing field', { version: 1, token: 'do-not-print' }],
  ['a port out of range', { ...valid, port: -1 }],
  ['a token with a newline', { ...valid, token: 'do-not-print\nx' }],
])('refuses a connection with %s without repeating it', async (_name, connection) => {
  const error: unknown = await askHost(JSON.stringify(connection), []).catch(
    (thrown: unknown) => thrown,
  );
  expect(error).toMatchObject({ code: 'missing_resource' });
  expect(String(error)).toContain('not a connection');
  expect(String(error)).not.toContain('do-not-print');
});

it('keeps a valid report of a worker, and refuses what it cannot trust', async () => {
  await using host = await serveRun(source());
  const { run } = parts(host.connection);
  const report = (event: object, version = 1) =>
    send(host.connection, {
      path: '/v1/report',
      body: JSON.stringify({ version, run, request: 'r', event }),
    });
  const diagnostic = { version: 1, kind: 'tinfra', code: 'resource_failed' };
  const full = { ...diagnostic, causes: [], cleanup: [], secret: 'hunter2' };
  expect(host.reports()).toEqual({ failures: [], unclosed: false });
  expect((await report({ kind: 'open', owner: 'a' })).status).toBe(204);
  expect(host.reports().unclosed).toBe(true);
  expect((await report({ kind: 'failed', diagnostic: full })).status).toBe(204);
  for (const corrupt of [
    { ...full, version: 2 },
    { ...full, kind: 'other' },
    { ...full, code: 'a secret' },
    diagnostic,
  ])
    expect((await report({ kind: 'failed', diagnostic: corrupt })).status).toBe(400);
  expect((await report({ kind: 'closed', owner: 'a' }, 2)).status).toBe(400);
  expect(host.reports().unclosed).toBe(true);
  expect(JSON.stringify(host.reports().failures)).not.toContain('hunter2');
  expect(host.reports().failures).toHaveLength(1);
});
