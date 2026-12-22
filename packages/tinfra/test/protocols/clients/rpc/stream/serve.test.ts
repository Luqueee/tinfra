import { expect, it } from 'vitest';
import { grpc, GrpcStatusError } from '../../../../../src/protocols/clients/rpc';
import { collect, count, double, echo, sum } from './fixture';

const insecure = { kind: 'insecure' } as const;

it('answers a unary call with the handler result and records it with its metadata', async () => {
  await using peer = await grpc.serve([
    grpc.handle(double, (request) => ({ value: request.value * 2n })),
  ]);
  await using client = grpc.client({ baseUrl: peer.address, security: insecure });
  const reply = await client
    .bind(double)
    .call({ value: 21n }, { metadata: { 'x-bot-id': ['bot-9'] } });
  expect(reply.value).toBe(42n);
  const call = await peer.waitFor((item) => item.method === 'fixture.stream.Counter/Double');
  expect(call).toMatchObject({
    handled: true,
    status: { code: 0 },
    metadata: { 'x-bot-id': ['bot-9'] },
  });
});

it('exposes the transport deadline for unary and streaming calls', async () => {
  const deadlines: (number | undefined)[] = [];
  await using peer = await grpc.serve([
    grpc.handle(double, (request, call) => {
      deadlines.push(call.deadline);
      return request;
    }),
    grpc.handle(count, async (_request, stream, call) => {
      deadlines.push(call.deadline);
      await stream.send({ value: 1n });
    }),
  ]);
  await using client = grpc.client({ baseUrl: peer.address, security: insecure });

  await client.bind(double).call({ value: 1n });
  expect(deadlines[0]).toBe(Infinity);

  const before = Date.now();
  await client.bind(double).call({ value: 1n }, { timeoutMs: 60_000 });
  expect(deadlines[1]).toBeGreaterThan(before + 50_000);
  expect(deadlines[1]).toBeLessThanOrEqual(Date.now() + 60_000);

  const streamBefore = Date.now();
  expect(await collect(client.bind(count).open({ value: 1n }, { timeoutMs: 60_000 }))).toEqual([
    1n,
  ]);
  expect(deadlines[2]).toBeGreaterThan(streamBefore + 50_000);
  expect(deadlines[2]).toBeLessThanOrEqual(Date.now() + 60_000);
});

it('plays server, client and bidirectional streams', async () => {
  await using peer = await grpc.serve([
    grpc.handle(count, async (request, stream) => {
      for (let value = 1n; value <= request.value; value++) await stream.send({ value });
    }),
    grpc.handle(sum, async (requests) => {
      let total = 0n;
      for await (const item of requests) total += item.value;
      return { value: total };
    }),
    grpc.handle(echo, async (requests, stream) => {
      for await (const item of requests) await stream.send({ value: item.value + 1000n });
    }),
  ]);
  await using client = grpc.client({ baseUrl: peer.address, security: insecure });
  expect(await collect(client.bind(count).open({ value: 3n }))).toEqual([1n, 2n, 3n]);
  const adding = client.bind(sum).open();
  await adding.send({ value: 4n });
  await adding.send({ value: 5n });
  expect((await adding.finish()).value).toBe(9n);
  const talking = client.bind(echo).open();
  const reading = collect(talking);
  await talking.send({ value: 1n });
  await talking.end();
  expect(await reading).toEqual([1001n]);
});

it('fails a call with the status a handler throws, and with INTERNAL for any other error', async () => {
  let fail: Error = new GrpcStatusError(5, 'no such bot');
  await using peer = await grpc.serve([
    grpc.handle(double, () => {
      throw fail;
    }),
  ]);
  await using client = grpc.client({ baseUrl: peer.address, security: insecure });
  expect(await client.bind(double).result({ value: 1n })).toMatchObject({
    status: { code: 5, message: 'no such bot' },
  });
  fail = new Error('boom');
  expect(await client.bind(double).result({ value: 1n })).toMatchObject({
    status: { code: 13, message: 'boom' },
  });
  expect(peer.calls.map((call) => call.status?.code)).toEqual([5, 13]);
});

it('answers UNIMPLEMENTED to a method without handler and lists it as not handled', async () => {
  await using peer = await grpc.serve([grpc.handle(double, (request) => request)]);
  await using client = grpc.client({ baseUrl: peer.address, security: insecure });
  const stream = client.bind(count).open({ value: 1n });
  await expect(collect(stream)).rejects.toMatchObject({ status: { code: 12 } });
  const call = await peer.waitFor((item) => !item.handled);
  expect(call).toMatchObject({ method: 'fixture.stream.Counter/Count', status: { code: 12 } });
});

it('aborts the handler signal when the client cancels', async () => {
  let aborted: Promise<void> | undefined;
  await using peer = await grpc.serve([
    grpc.handle(count, async (_request, stream, call) => {
      aborted = new Promise((resolve) => call.signal.addEventListener('abort', () => resolve()));
      await stream.send({ value: 1n });
      await aborted;
    }),
  ]);
  await using client = grpc.client({ baseUrl: peer.address, security: insecure });
  const stream = client.bind(count).open({ value: 9n });
  for await (const _ of stream) {
    stream.cancel();
    break;
  }
  await aborted;
  expect(aborted).toBeDefined();
});

it('stops answering once closed, and refuses a server without handlers', async () => {
  const peer = await grpc.serve([grpc.handle(double, (request) => request)]);
  await using client = grpc.client({ baseUrl: peer.address, security: insecure });
  await peer.close();
  const result = await client.bind(double).result({ value: 1n }, { timeoutMs: 1000 });
  expect(result.status.code).not.toBe(0);
  await expect(grpc.serve([])).rejects.toThrow('at least one handler');
});
