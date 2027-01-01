import { afterAll, beforeAll, expect, it } from 'vitest';
import { outcomeOf } from '../../../../../src/protocols/checks';
import { StreamCallError, UnaryCallError, grpc } from '../../../../../src/protocols/clients/rpc';
import type { UnaryResult } from '../../../../../src/protocols/clients/rpc';
import { get, raw, serve, sum, talk, watch, oversized } from './server';
import type { Item } from './server';

const unhandled: unknown[] = [];
const record = (reason: unknown) => unhandled.push(reason);
let peer: Awaited<ReturnType<typeof serve>>;
let odd: Awaited<ReturnType<typeof raw>>;
const open = (address = peer.address) =>
  grpc.client({ baseUrl: address, security: { kind: 'insecure' } });
let client: ReturnType<typeof open>;

beforeAll(async () => {
  process.on('unhandledRejection', record);
  process.on('uncaughtException', record);
  peer = await serve();
  odd = await raw();
  client = open();
});
afterAll(async () => {
  await client[Symbol.asyncDispose]();
  await peer.close();
  await odd.close();
  // Late rejections and listeners of cancelled calls get a turn before the verdict.
  await new Promise((resolve) => setTimeout(resolve, 100));
  process.off('unhandledRejection', record);
  process.off('uncaughtException', record);
  expect(unhandled).toEqual([]);
});

/** Who ended the call and how the checks read it. */
const verdict = (ended: { status: { code: number }; endedBy?: string; trailers: object }) => [
  ended.status.code,
  ended.endedBy ?? '-',
  outcomeOf(ended, false).kind,
  'x-reason' in ended.trailers,
];

const unary = (command: string, options?: Parameters<ReturnType<typeof bound>['result']>[1]) =>
  bound().result({ command }, options);
const bound = () => client.bind(get);
const cancel = () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 50);
  return controller.signal;
};

it.each<[string, string, () => Promise<UnaryResult<unknown>>, unknown[]]>([
  ['OK', 'the server', () => unary('echo'), [0, '-', 'accepted', false]],
  [
    'caller cancel',
    'the caller',
    () => unary('hang', { signal: cancel() }),
    [1, 'caller', 'cancelled', false],
  ],
  [
    'already aborted',
    'the caller',
    () => unary('hang', { signal: AbortSignal.abort() }),
    [1, 'caller', 'cancelled', false],
  ],
  [
    'own deadline',
    'the deadline',
    () => unary('hang', { timeoutMs: 100 }),
    [4, 'deadline', 'transport', false],
  ],
  [
    'expired deadline',
    'the deadline',
    () => unary('hang', { timeoutMs: 0 }),
    [4, 'deadline', 'transport', false],
  ],
  [
    'server CANCELLED',
    'the server',
    () => unary('cancelled', { signal: new AbortController().signal }),
    [1, '-', 'crashed', false],
  ],
  [
    'server DEADLINE_EXCEEDED',
    'the server',
    () => unary('deadline', { timeoutMs: 5000 }),
    [4, '-', 'crashed', false],
  ],
  ['UNAVAILABLE', 'the server', () => unary('unavailable'), [14, '-', 'crashed', false]],
  ['NOT_FOUND', 'the server', () => unary('not-found'), [5, '-', 'refused', true]],
  ['quota before headers', 'the server', () => unary('quota'), [8, '-', 'refused', true]],
  ['quota after headers', 'the server', () => unary('quota-late'), [8, '-', 'refused', true]],
  // A status sent instead of headers arrives with their fields as trailers; after headers it may bring none.
  [
    'quota, bare, before headers',
    'the server',
    () => unary('quota-bare'),
    [8, '-', 'refused', false],
  ],
  [
    'quota, bare, after headers',
    'the server',
    () => unary('quota-bare-late'),
    [8, '-', 'unclassified', false],
  ],
  ['reply over 4 MiB', 'the transport', () => unary('big'), [8, '-', 'unclassified', false]],
  [
    'request over 4 MiB',
    'the transport',
    () => bound().result({ payload: oversized() }),
    [8, '-', 'unclassified', false],
  ],
])('unary %s, ended by %s', async (_, __, call, expected) => {
  expect(verdict(await call())).toEqual(expected);
});

it('runs the work of a call whose reply is too large exactly once', async () => {
  const before = peer.work.length;
  await unary('big');
  await client.bind(watch).open({ command: 'big' }).done;
  expect(peer.work.slice(before)).toEqual(['big', 'big']);
});

it('ends a streamed or compressed reply over 4 MiB as RESOURCE_EXHAUSTED', async () => {
  const streamed = client.bind(watch).open({ command: 'big' });
  const error = await read(streamed).catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(StreamCallError);
  expect(outcomeOf(error, true).kind).toBe('unclassified');
  expect(verdict(await streamed.done)).toEqual([8, '-', 'unclassified', false]);
  await using compressed = open(odd.address);
  expect(verdict(await compressed.bind(get).result({}))).toEqual([8, '-', 'unclassified', false]);
  const both = compressed.bind(watch).open({});
  await expect(read(both)).rejects.toBeInstanceOf(StreamCallError);
  expect(verdict(await both.done)).toEqual([8, '-', 'unclassified', false]);
});

it('keeps a status whose text is not UTF-8', async () => {
  await using other = open(odd.address);
  const upload = other.bind(sum).open();
  const error = await upload.finish().catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(StreamCallError);
  const ended = await upload.done;
  expect(ended.status.code).toBe(3);
  expect(ended.trailers['x-raw']).toEqual(['kept']);
});

it('keeps 64-bit values, presence and the chosen oneof member', async () => {
  const sent: Partial<Item> = { command: 'echo', big: 9007199254740993n, maybe: 0 };
  const text = await bound().call({ ...sent, choice: { case: 'count', value: -(2n ** 62n) } });
  expect(text.big).toBe(9007199254740993n);
  expect(text.maybe).toBe(0);
  expect(text.choice).toEqual({ case: 'count', value: -(2n ** 62n) });
  const absent = await bound().call({ command: 'echo' });
  expect(Object.hasOwn(absent, 'maybe')).toBe(false);
  expect(absent.choice.case).toBeUndefined();
});

it('asserts a code on the result and fails with names and codes only', async () => {
  const found = await unary('not-found');
  expect(found.expectCode(grpc.status.NOT_FOUND)).toBe(found);
  const wrong = await unary('echo');
  expect(() => wrong.expectCode(grpc.status.NOT_FOUND)).toThrow(
    'fixture.status.Probe/Get: expected gRPC NOT_FOUND, got OK',
  );
  expect(() => found.expectCode(grpc.status.OK)).toThrow(UnaryCallError);
  const stream = client.bind(watch).open({ command: 'not-found' });
  const ended = await stream.done;
  expect(() => ended.expectCode(grpc.status.OK)).toThrow('expected gRPC OK, got NOT_FOUND');
  const rejected = await bound()
    .call({ command: 'not-found' })
    .catch((cause: unknown) => cause);
  expect(outcomeOf(rejected, true)).toEqual({ kind: 'refused', label: 'got gRPC NOT_FOUND' });
});

async function read(stream: AsyncIterable<unknown>) {
  const messages: unknown[] = [];
  for await (const message of stream) messages.push(message);
  return messages;
}

it('sends the trailers of a stream and receives after its half-close', async () => {
  const chat = client.bind(talk).open();
  await chat.send({ command: 'echo' });
  await chat.end();
  expect((await read(chat)).length).toBe(2);
  expect((await chat.done).expectCode(grpc.status.OK).endedBy).toBeUndefined();
  const failed = client.bind(watch).open({ command: 'not-found' });
  expect((await failed.done).trailers['x-reason']).toEqual(['not-found']);
});

it('says who ended a stream: leaving, cancelling unread, deadline or the server', async () => {
  const left = client.bind(watch).open({ command: 'hang' });
  for await (const message of left) {
    expect(message).toBeDefined();
    break;
  }
  expect(verdict(await left.done)).toEqual([1, 'caller', 'cancelled', false]);

  const unread = client.bind(watch).open({ command: 'hang' });
  unread.cancel();
  expect(verdict(await unread.done)).toEqual([1, 'caller', 'cancelled', false]);

  const expired = client.bind(watch).open({ command: 'hang' }, { timeoutMs: 100 });
  expect(verdict(await expired.done)).toEqual([4, 'deadline', 'transport', false]);

  // The server's CANCELLED stays the server's although the caller cancels afterwards.
  const theirs = client.bind(watch).open({ command: 'cancelled' });
  await theirs.done;
  theirs.cancel();
  expect(verdict(await theirs.done)).toEqual([1, '-', 'crashed', false]);
  await expect(read(theirs)).rejects.toBeInstanceOf(StreamCallError);

  const ours = client.bind(talk).open();
  ours.cancel();
  await expect(ours.send({ command: 'cancelled' })).rejects.toThrow('Stream has ended');
  expect(await read(ours)).toEqual([]);
});

it('closes only its own channel while other calls run', async () => {
  const other = open();
  const waiting = unary('hang', { timeoutMs: 400 });
  const calls = [other.bind(get).call({ command: 'echo' }), bound().call({ command: 'echo' })];
  await Promise.all(calls);
  const streaming = other.bind(watch).open({ command: 'hang' });
  await streaming[Symbol.asyncDispose]();
  await other[Symbol.asyncDispose]();
  expect((await bound().call({ command: 'echo' })).command).toBe('echo');
  expect((await waiting).endedBy).toBe('deadline');
  await expect(other.bind(get).call({})).rejects.toThrow('disposed');
});
