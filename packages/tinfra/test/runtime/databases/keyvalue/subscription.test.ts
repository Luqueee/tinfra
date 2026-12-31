import { expect, it } from 'vitest';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { drivers } from '../../../../src/runtime';
import { TinfraError } from '../../../../src/runtime/errors';
import { gate, misuse } from '../support';
import { memoryKeyValueDriver } from './memory-driver';

async function subscribed() {
  const memory = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(memory.driver, {});
  const events = await client.subscribe(['orders']);
  const publish = async (...messages: string[]) => {
    for (const message of messages) await client.publish('orders', message);
  };
  return { ...memory, client, events, publish };
}

const on = (message: unknown) => ({ channel: 'orders', message });
const within = { timeoutMs: 1000 };

it('gives receive and one iterator the same queue, in order, one reader at a time', async () => {
  const { client, events, publish, bus } = await subscribed();
  await publish('A', 'B', 'C');
  expect(await events.receive(within)).toEqual(on('A'));
  expect(await events.receive(within)).toEqual(on('B'));
  const seen: unknown[] = [];
  for await (const message of events) {
    seen.push(message);
    await expect(events.receive(within)).rejects.toMatchObject({ code: 'subscription_busy' });
    expect(() => events[Symbol.asyncIterator]()).toThrow('once');
    break;
  }
  expect(seen).toEqual([on('C')]);
  // The early exit closed it, once; disposing again releases nothing more.
  expect(bus.closed).toBe(1);
  await expect(events.receive(within)).rejects.toMatchObject({ code: 'subscription_closed' });
  await events[Symbol.asyncDispose]();
  await client[Symbol.asyncDispose]();
  expect(bus.closed).toBe(1);
});

it('refuses a second read while one is pending, without taking its message', async () => {
  const { client, events, publish } = await subscribed();
  await using _ = client;
  const first = events.receive(within);
  await expect(events.receive(within)).rejects.toMatchObject({ code: 'subscription_busy' });
  expect(() => events[Symbol.asyncIterator]()).toThrow('Another read');
  await publish('A', 'B');
  expect(await first).toEqual(on('A'));
  expect(await events.receive(within)).toEqual(on('B'));
});

it('closes the subscriber when the body of the loop throws', async () => {
  const { client, events, publish, bus } = await subscribed();
  await using _ = client;
  await publish('A');
  await expect(
    (async () => {
      for await (const { message } of events) throw new Error(`failed on ${message}`);
    })(),
  ).rejects.toThrow('failed on A');
  expect(bus.closed).toBe(1);
});

it('ends the iteration and rejects a pending receive as closed when the client is disposed', async () => {
  const { client, events, bus } = await subscribed();
  const other = await client.subscribe(['other']);
  const pending = events.receive(within);
  const iterating = (async () => {
    for await (const _ of other) return 'message';
    return 'ended';
  })();
  const rejected = expect(pending).rejects.toMatchObject({ code: 'subscription_closed' });
  await client[Symbol.asyncDispose]();
  await rejected;
  expect(await iterating).toBe('ended');
  expect(bus.closed).toBe(2);
});

it('releases a subscriber that is confirmed after its client was disposed', async () => {
  const { driver, bus, listeners } = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(driver, {});
  const stop = gate();
  bus.confirm = () => stop.pass();
  const rejected = expect(client.subscribe(['orders'])).rejects.toThrow('client is closed');
  await stop.entered;
  await client[Symbol.asyncDispose]();
  await rejected;
  stop.release();
  await expect.poll(() => bus.closed).toBe(1);
  expect(listeners.size).toBe(0);
});

it('reports a subscriber that cannot be closed to whoever disposes it', async () => {
  const { client, events, bus } = await subscribed();
  bus.closing = async () => {
    throw new Error('quit failed');
  };
  await expect(events[Symbol.asyncDispose]()).rejects.toThrow('quit failed');
  await client[Symbol.asyncDispose]();
  expect(bus.closed).toBe(1);
});

it('reads what had arrived before the connection was lost, then fails instead of resubscribing', async () => {
  const { client, events, publish, bus, listeners } = await subscribed();
  await using _ = client;
  await publish('A');
  bus.disconnect();
  expect(await events.receive(within)).toEqual(on('A'));
  const lost = { code: 'subscription_disconnected' };
  await expect(events.receive(within)).rejects.toMatchObject(lost);
  await expect(events[Symbol.asyncIterator]().next()).rejects.toMatchObject(lost);
  expect([bus.closed, listeners.size]).toEqual([1, 0]);
});

it('fails a pending receive when the connection is lost', async () => {
  const { client, events, bus } = await subscribed();
  await using _ = client;
  const rejected = expect(events.receive(within)).rejects.toMatchObject({
    code: 'subscription_disconnected',
  });
  bus.disconnect();
  await rejected;
});

it('fails instead of dropping messages once a reader is 10 000 behind', async () => {
  const { client, events, publish, bus } = await subscribed();
  await using _ = client;
  for (let index = 0; index < 10_000; index += 1) await publish(String(index));
  expect(await events.receive(within)).toEqual(on('0'));
  await publish('last that fits', 'one too many');
  const failure: unknown = await events.receive(within).catch((error: unknown) => error);
  expect(TinfraError.is(failure)).toBe(true);
  expect(failure).toMatchObject({ code: 'subscription_overflow' });
  expect(bus.closed).toBe(1);
});

/** A schema that turns `{ id: string }` into the number of its id, later. */
const order: StandardSchemaV1<unknown, { readonly id: number }> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    async validate(value) {
      const id: unknown = typeof value === 'object' && value ? Reflect.get(value, 'id') : undefined;
      return typeof id === 'string'
        ? { value: { id: Number(id) } }
        : { issues: [{ message: `got ${String(id)}`, path: ['id'] }] };
    },
  },
};

async function orders() {
  const memory = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(memory.driver, {});
  const events = await client.subscribe(['orders'], { json: order });
  return { ...memory, client, events };
}

it('parses and validates each message, keeping the output of an asynchronous schema', async () => {
  const { client, events } = await orders();
  await using _ = client;
  await client.publish('orders', '{"id":"7"}');
  await client.publish('orders', '{"id":"8"}');
  const first: { readonly id: number } = (await events.receive(within)).message;
  expect(first).toEqual({ id: 7 });
  for await (const { message } of events) {
    expect(message).toEqual({ id: 8 });
    break;
  }
});

const refused = [{ message: 'The value does not match the schema', path: ['id'] }];

for (const [payload, issues, problem] of [
  ['{"id":41secret', undefined, 'is not valid JSON'],
  ['{"id":4141}', refused, 'does not match its schema at id'],
] as const)
  it(`ends the subscription on a message that ${problem}, without quoting it`, async () => {
    const { client, events, bus } = await orders();
    await using _ = client;
    await client.publish('orders', payload);
    await client.publish('orders', '{"id":"7"}');
    const failure: unknown = await events.receive(within).catch((error: unknown) => error);
    expect(TinfraError.is(failure)).toBe(true);
    expect(failure).toMatchObject({ code: 'message_invalid', channel: 'orders' });
    // A failure with a single cause has no `issues`, and ours never carry the validator's text.
    expect(Reflect.get(Object(failure), 'issues')).toStrictEqual(issues);
    expect(String(failure)).toContain(`Message on channel orders ${problem}`);
    if (!(failure instanceof Error)) throw new Error('Expected an error');
    const reported = [failure.message, JSON.stringify(failure), String(failure.cause)].join(' ');
    expect(reported).not.toMatch(/41|secret/);
    // The next message is not read in its place.
    await expect(events.receive(within)).rejects.toBe(failure);
    expect(bus.closed).toBe(1);
  });

it('refuses options that carry no usable schema, before the store is asked', async () => {
  const { driver, listeners } = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(driver, {});
  for (const options of [
    {},
    { json: 'order' },
    { json: null },
    { json: { '~standard': null } },
    { json: { '~standard': {} } },
    { json: { '~standard': { validate: true } } },
  ])
    await expect(misuse(client, 'subscribe', ['orders'], options)).rejects.toThrow(
      'Standard Schema',
    );
  expect(listeners.size).toBe(0);
});

it('accepts a schema that is a function, as some libraries make them', async () => {
  const { driver } = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(driver, {});
  const schema = Object.assign(() => undefined, { '~standard': order['~standard'] });
  await using events = await client.subscribe(['orders'], { json: schema });
  await client.publish('orders', '{"id":"7"}');
  expect((await events.receive(within)).message).toEqual({ id: 7 });
});

it('refuses a subscription confirmed while its client is closing, and lets it go once', async () => {
  const { driver, bus, listeners } = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(driver, {});
  const confirming = gate();
  bus.confirm = () => confirming.pass();
  const rejected = expect(client.subscribe(['late'])).rejects.toThrow('client is closed');
  await confirming.entered;
  bus.confirm = async () => {};
  await client.subscribe(['newer']);
  // The disposal is still busy with the newer subscription when the older one is confirmed.
  const quitting = gate();
  bus.closing = () => quitting.pass();
  const disposed = client[Symbol.asyncDispose]();
  await quitting.entered;
  bus.closing = async () => {};
  confirming.release();
  await rejected;
  quitting.release();
  await disposed;
  expect([bus.closed, listeners.size]).toEqual([2, 0]);
});
