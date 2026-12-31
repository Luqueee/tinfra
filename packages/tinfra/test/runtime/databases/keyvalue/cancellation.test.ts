import { getEventListeners } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { drivers } from '../../../../src/runtime';
import { drain, gate, gatedSchema, misuse } from '../support';
import { memoryKeyValueDriver } from './memory-driver';

const reason = new Error('the test gave up');
const within = { timeoutMs: 1000 };
const on = (message: unknown) => ({ channel: 'orders', message });
const fakeClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

afterEach(() => void vi.useRealTimers());

async function subscribed(signal?: AbortSignal) {
  const memory = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(memory.driver, {}, signal ? { signal } : {});
  const events = await client.subscribe(['orders']);
  const publish = (message: string) => client.publish('orders', message);
  return { ...memory, client, events, publish };
}

it('takes nothing when the wait for a message times out', async () => {
  const { client, events, publish } = await subscribed();
  await using _ = client;
  fakeClock();
  const late = expect(events.receive(within)).rejects.toMatchObject({ code: 'timeout' });
  vi.advanceTimersByTime(1000);
  await late;
  await publish('A');
  await publish('B');
  expect(await events.receive(within)).toEqual(on('A'));
  expect(await events.receive(within)).toEqual(on('B'));
});

it('rejects with the reason of an aborted signal and leaves the message where it was', async () => {
  const { client, events, publish } = await subscribed();
  await using _ = client;
  await publish('A');
  await expect(events.receive({ timeoutMs: 1000, signal: AbortSignal.abort(reason) })).rejects.toBe(
    reason,
  );
  expect(await events.receive(within)).toEqual(on('A'));
});

it('loses a wait aborted just before the message arrives, not the message', async () => {
  const { client, events, publish } = await subscribed();
  await using _ = client;
  const controller = new AbortController();
  const rejected = expect(
    events.receive({ timeoutMs: 1000, signal: controller.signal }),
  ).rejects.toBe(reason);
  await drain();
  controller.abort(reason);
  await publish('A');
  await rejected;
  expect(await events.receive(within)).toEqual(on('A'));
});

it('delivers once when a message and an abort race', async () => {
  const { client, events, publish } = await subscribed();
  await using _ = client;
  const controller = new AbortController();
  const reading = events
    .receive({ timeoutMs: 1000, signal: controller.signal })
    .catch((error: unknown) => error);
  await drain();
  const published = publish('A');
  controller.abort(reason);
  await published;
  const outcome = await reading;
  await publish('B');
  const next = await events.receive(within);
  // Either the read got A, or it was cancelled and A is still first.
  expect([outcome, next]).toEqual(outcome === reason ? [reason, on('A')] : [on('A'), on('B')]);
});

it('cancels a read in the middle of an asynchronous validation without losing the message', async () => {
  const memory = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(memory.driver, {});
  const { schema, seen, stop } = gatedSchema(1);
  const events = await client.subscribe(['orders'], { json: schema });
  await client.publish('orders', '1');
  await client.publish('orders', '2');
  const controller = new AbortController();
  const rejected = expect(
    events.receive({ timeoutMs: 1000, signal: controller.signal }),
  ).rejects.toBe(reason);
  await stop.entered;
  controller.abort(reason);
  await rejected;
  // The late result of the cancelled validation changes nothing.
  stop.release();
  await drain();
  expect((await events.receive(within)).message).toBe(1);
  expect((await events.receive(within)).message).toBe(2);
  expect(seen.calls).toBe(3);
});

it('bounds the wait for a message, not its validation', async () => {
  const memory = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(memory.driver, {});
  const { schema, stop } = gatedSchema(1);
  const events = await client.subscribe(['orders'], { json: schema });
  await client.publish('orders', '1');
  fakeClock();
  const reading = events.receive({ timeoutMs: 5 });
  await stop.entered;
  vi.advanceTimersByTime(60_000);
  stop.release();
  expect((await reading).message).toBe(1);
});

it('rejects the reads and closes everything when the owner cancels', async () => {
  const controller = new AbortController();
  const { client, events, log, bus } = await subscribed(controller.signal);
  const other = await client.subscribe(['other']);
  const database = await client.database(1);
  const receiving = expect(events.receive(within)).rejects.toBe(reason);
  const iterating = expect(other[Symbol.asyncIterator]().next()).rejects.toBe(reason);
  controller.abort(reason);
  await receiving;
  await iterating;
  await expect(client.get('k')).rejects.toBe(reason);
  await expect(database.get('k')).rejects.toBe(reason);
  await expect(events.receive(within)).rejects.toBe(reason);
  await client[Symbol.asyncDispose]();
  expect([log.closes, bus.closed]).toEqual([2, 2]);
  expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
});

it('opens nothing for an owner that already cancelled', async () => {
  const { driver, log } = memoryKeyValueDriver();
  await expect(
    drivers.keyValueClient(driver, {}, { signal: AbortSignal.abort(reason) }),
  ).rejects.toBe(reason);
  expect(log.connects).toBe(0);
});

it('releases a subscriber confirmed after its owner cancelled', async () => {
  const { driver, bus, listeners } = memoryKeyValueDriver();
  const controller = new AbortController();
  await using client = await drivers.keyValueClient(driver, {}, { signal: controller.signal });
  const stop = gate();
  bus.confirm = () => stop.pass();
  const rejected = expect(client.subscribe(['orders'])).rejects.toBe(reason);
  await stop.entered;
  controller.abort(reason);
  await rejected;
  stop.release();
  await expect.poll(() => bus.closed).toBe(1);
  expect(listeners.size).toBe(0);
});

it('leaves no listener or timer behind after reads that deliver, time out or are cancelled', async () => {
  const { client, events, publish } = await subscribed();
  await using _ = client;
  fakeClock();
  const controller = new AbortController();
  const signal = controller.signal;
  for (let index = 0; index < 50; index += 1) {
    const delivered = events.receive({ timeoutMs: 60_000, signal });
    await drain();
    expect(vi.getTimerCount()).toBe(1);
    await publish('A');
    await delivered;
    expect(vi.getTimerCount()).toBe(0);
  }
  const cancelled = expect(events.receive({ timeoutMs: 60_000, signal })).rejects.toBe(reason);
  await drain();
  controller.abort(reason);
  await cancelled;
  expect(vi.getTimerCount()).toBe(0);
  expect(getEventListeners(signal, 'abort')).toHaveLength(0);
});

it('refuses a wait without a usable deadline or signal', async () => {
  const { client, events } = await subscribed();
  await using _ = client;
  for (const options of [
    { timeoutMs: 0 },
    { timeoutMs: 1.5 },
    { timeoutMs: Number.POSITIVE_INFINITY },
    { timeoutMs: 2 ** 31 },
    {},
    { timeoutMs: 10, signal: 'soon' },
  ])
    await expect(misuse(events, 'receive', options)).rejects.toMatchObject({
      code: 'invalid_options',
    });
});
