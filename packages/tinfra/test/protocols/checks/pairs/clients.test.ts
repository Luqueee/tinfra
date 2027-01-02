import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { concurrency } from '../../../../src/protocols/checks';
import { bindGenerated } from '../../../../src/protocols/clients/http/client/members';
import type { HttpClient } from '../../../../src/protocols/clients/http/client/types';
import type { http } from '../../../../src/protocols';
import { grpc } from '../../../../src/protocols/clients/rpc';
import { peer, reply, schema } from '../../clients/http/operation/fixtures';
import { get, serve } from '../../clients/rpc/status/server';
import { rejection } from './team';

const any = schema<unknown, true>(() => true);
const params = schema<{ readonly id: string }, { readonly id: string }>((value) =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
    ? { id: value.id }
    : undefined,
);
type Client = HttpClient<
  ReturnType<
    typeof http.define<{
      pay: {
        method: 'POST';
        path: '/pay/{id}';
        input: { path: typeof params };
        responses: { 201: typeof any; 409: typeof any };
      };
    }>
  >
>;

const isClient = (value: unknown): value is Client =>
  typeof value === 'object' && value !== null && 'pay' in value;

/** The client of a contract that is read from the module that `tinfra generate` writes. */
async function generated(url: string): Promise<Client> {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-pairs-'));
  try {
    await mkdir(join(root, 'contracts'));
    await writeFile(
      join(root, 'contracts', 'api.mjs'),
      `export const format = 1;
export const binding = 'api';
const ok = { '~standard': { version: 1, vendor: 'test', validate: (value) => ({ value }) } };
const pay = { method: 'POST', path: '/pay/{id}', input: { path: ok }, responses: { 201: ok, 409: ok } };
export default { format, binding, contract: { pay } };
`,
    );
    const client = await bindGenerated()({ url }, { binding: 'api', outputRoot: root });
    if (isClient(client)) return client;
    throw new Error('The generated client has no `pay`');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

type Bank = 'refuses' | 'crashes' | 'large';

/** A bank that takes one payment per id, and counts the requests that reach it. */
async function bank(kind: Bank) {
  const requests: string[] = [];
  const paid = new Set<string>();
  const open = new Set<string>();
  const server = await peer(async (request, response) => {
    requests.push(request.url ?? '');
    const id = request.url?.split('/').at(-1) ?? '';
    const overlapped = open.has(id);
    open.add(id);
    await pause(50);
    open.delete(id);
    if (kind === 'crashes' && overlapped) return reply(response, 500);
    if (paid.has(id)) return reply(response, 409, '{}');
    paid.add(id);
    const size = kind === 'large' ? 2 * 1024 * 1024 : 0;
    reply(response, 201, `{"receipt":"${'x'.repeat(size)}"}`);
  });
  return { server, requests, paid: (id: string) => paid.has(id) };
}

async function paying(kind: Bank) {
  const made = await bank(kind);
  const client = await generated(made.server.url);
  const pay = ({ id }: { readonly id: string }) => client.pay.result({ path: { id } });
  const check = concurrency({
    run: { ana: pay, leo: pay },
    read: ({ id }) => made.paid(id),
    attempts: 3,
  });
  return { check, requests: made.requests, close: made.server.close };
}

describe('check.concurrency with a generated HTTP client', () => {
  it('takes a refusal, and sends nothing again', async () => {
    const made = await paying('refuses');
    try {
      await expect(made.check).resolves.toMatchObject({ verdict: 'passed' });
      // Four orders and three pairs, two requests each.
      expect(made.requests).toHaveLength(14);
    } finally {
      await made.close();
    }
  });

  it.each([
    ['crashes', 'got 500'],
    ['large', 'HTTP 201'],
  ] as const)('fails when the bank %s', async (kind, label) => {
    const made = await paying(kind);
    try {
      const error = await rejection(made.check);
      expect(error.report.verdict).toBe('failed');
      expect(error.message).toMatch(new RegExp(`\`(ana|leo)\` ${label}`));
    } finally {
      await made.close();
    }
  });
});

type Seat = { taken: boolean; open: number };
type Command = (seat: Seat) => string;

/** Two gRPC calls of a real server, whose command says what the server answers. */
async function booking(command: Command) {
  const server = await serve();
  const client = grpc.client({ baseUrl: server.address, security: { kind: 'insecure' } });
  const book = async ({ data }: { readonly data: Seat }) => {
    const sent = command(data);
    data.taken = true;
    data.open += 1;
    try {
      // Longer than any start delay of a pair: the two calls of a pair are always open at once.
      await pause(50);
      return await client.bind(get).result({ command: sent });
    } finally {
      data.open -= 1;
    }
  };
  const check = concurrency({
    given: (): Seat => ({ taken: false, open: 0 }),
    run: { ana: book, leo: book },
    read: ({ data }) => data.taken,
    attempts: 3,
  });
  const close = async () => {
    await client[Symbol.asyncDispose]();
    await server.close();
  };
  return { check, work: server.work, close };
}

describe('check.concurrency with a gRPC client', () => {
  it('takes a refusal, and sends nothing again', async () => {
    const made = await booking((seat) => (seat.taken ? 'quota' : 'book'));
    try {
      await expect(made.check).resolves.toMatchObject({ verdict: 'passed' });
      expect(made.work).toHaveLength(14);
    } finally {
      await made.close();
    }
  });

  it.each<[string, Command, string, string]>([
    [
      'an overlap crashes the service',
      (seat) => (seat.open > 0 ? 'unavailable' : seat.taken ? 'quota' : 'book'),
      'operation_crashed',
      'got gRPC UNAVAILABLE',
    ],
    [
      // The client cannot tell its own limit from a server that gave up after its headers.
      'the reply to a write is over the limit of the client',
      (seat) => (seat.taken ? 'quota' : 'big'),
      'unclassified',
      'got gRPC RESOURCE_EXHAUSTED without trailers',
    ],
  ])('fails when %s', async (_, command, evidence, label) => {
    const made = await booking(command);
    try {
      const error = await rejection(made.check);
      const violations = error.report.verdict === 'failed' ? error.report.violations : [];
      expect(violations[0]).toMatchObject({ evidence, answer: label });
    } finally {
      await made.close();
    }
  });
});
