import { expect, it } from 'vitest';
import { defineKeyValueDriver, drivers } from '../../../../src/runtime';
import { TinfraError } from '../../../../src/runtime/errors';
import type { KeyValueDriverSpec } from '../../../../src/runtime';
import { drain, gate, misuse } from '../support';
import { memoryKeyValueDriver } from './memory-driver';

it('reads, writes, counts and deletes through any driver', async () => {
  const { driver } = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(driver, {});
  await client.set('session:1', 'a');
  await client.set('session:2', 'b', { ttlMs: 60_000 });
  await client.set('other', 'c');
  expect(await client.get('session:1')).toBe('a');
  expect(await client.get('nothing')).toBeUndefined();
  expect(await client.exists('other')).toBe(true);
  expect(await client.count('session:*')).toBe(2);
  expect(await client.count()).toBe(3);
  expect(await client.delete('other')).toBe(true);
  expect(await client.delete('other')).toBe(false);
});

it('rejects an invalid key, value, pattern or lifetime before the driver is called', async () => {
  const { driver, store } = memoryKeyValueDriver();
  await using typed = await drivers.keyValueClient(driver, {});
  // What a caller that ignores the types, or plain JavaScript, can pass.
  const client: {
    get(key: unknown): Promise<unknown>;
    set(key: unknown, value: unknown, options?: unknown): Promise<void>;
    count(pattern: unknown): Promise<number>;
  } = typed;
  await expect(client.set('', 'v')).rejects.toThrow('non-empty string');
  await expect(client.get('')).rejects.toThrow('non-empty string');
  await expect(client.set('k', 1)).rejects.toThrow('must be a string');
  for (const ttlMs of [0, -1, 1.5, Number.NaN, 2 ** 53, '1000'])
    await expect(client.set('k', 'v', { ttlMs })).rejects.toThrow('whole number');
  await expect(client.count(1)).rejects.toThrow('pattern');
  expect(store.size).toBe(0);
});

it('closes the connection once, however often the client is disposed', async () => {
  const { driver, log } = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(driver, {});
  await client[Symbol.asyncDispose]();
  await client[Symbol.asyncDispose]();
  expect(log.closes).toBe(1);
});

it('fails to open with the message of the driver', async () => {
  const { driver, log } = memoryKeyValueDriver();
  log.failWith = new Error('refused');
  await expect(drivers.keyValueClient(driver, {})).rejects.toThrow('refused');
});

it('builds a driver from a spec and closes the native connection once', async () => {
  const calls: string[] = [];
  const spec: KeyValueDriverSpec<null> = {
    name: 'fake',
    connect: async () => null,
    close: async () => {
      calls.push('close');
    },
    get: async () => 'x',
    set: async () => {},
    delete: async () => true,
    exists: async () => true,
    scan: async () => ['k'],
    ttl: async () => -2,
  };
  const connection = await defineKeyValueDriver(spec).connect(
    {},
    { signal: new AbortController().signal },
  );
  expect(await connection.get('k')).toBe('x');
  await connection[Symbol.asyncDispose]();
  await connection[Symbol.asyncDispose]();
  expect(calls).toEqual(['close']);
});

it('publishes and subscribes through any driver that offers it', async () => {
  const { driver } = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(driver, {});
  await using inbox = await client.subscribe(['events:greeter', 'audit:*']);
  expect(await client.channels('events:*')).toEqual(['events:greeter']);
  expect(await client.publish('events:greeter', 'a')).toBe(1);
  expect(await client.publish('audit:x', 'b')).toBe(1);
  expect(await client.publish('events:other', 'c')).toBe(0);
  const seen: unknown[] = [];
  for await (const message of inbox) {
    seen.push(message);
    if (seen.length === 2) break;
  }
  expect(seen).toEqual([
    { channel: 'events:greeter', message: 'a' },
    { channel: 'audit:x', message: 'b' },
  ]);
});

it('checks publish and subscribe arguments, and says when the store has no publish/subscribe', async () => {
  const { driver } = memoryKeyValueDriver();
  await using typed = await drivers.keyValueClient(driver, {});
  const client: {
    publish(channel: unknown, message: unknown): Promise<number>;
    subscribe(channels: unknown): Promise<unknown>;
  } = typed;
  await expect(client.publish('', 'm')).rejects.toThrow('channel must be a non-empty string');
  await expect(client.publish('c', 1)).rejects.toThrow('message must be a string');
  await expect(client.subscribe([])).rejects.toThrow('at least one channel');
  await expect(client.subscribe(['ok', ''])).rejects.toThrow('channel must be a non-empty string');
});

it('says so when the store has no publish/subscribe', async () => {
  const spec: KeyValueDriverSpec<null> = {
    name: 'bare',
    connect: async () => null,
    close: async () => undefined,
    get: async () => undefined,
    set: async () => undefined,
    delete: async () => false,
    exists: async () => false,
    scan: async () => [],
    ttl: async () => -2,
  };
  await using client = await drivers.keyValueClient(defineKeyValueDriver(spec), {});
  const unsupported = 'does not support publish/subscribe';
  await expect(misuse(client, 'publish', 'c', 'm')).rejects.toThrow(unsupported);
  await expect(misuse(client, 'channels')).rejects.toThrow(unsupported);
  await expect(misuse(client, 'subscribe', ['c'])).rejects.toThrow(unsupported);
});

it('ends the subscriptions of a client when the client is disposed, and reads a subscription once', async () => {
  const { driver } = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(driver, {});
  const inbox = await client.subscribe(['c']);
  const reading = (async () => {
    for await (const _ of inbox) return 'message';
    return 'ended';
  })();
  await client[Symbol.asyncDispose]();
  expect(await reading).toBe('ended');
  expect(() => inbox[Symbol.asyncIterator]()).toThrow('once');
});

it('fails a reader that falls too far behind instead of growing without bound', async () => {
  const { driver } = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(driver, {});
  await using inbox = await client.subscribe(['c']);
  for (let index = 0; index < 10_001; index += 1) await client.publish('c', String(index));
  await expect(inbox[Symbol.asyncIterator]().next()).rejects.toMatchObject({
    code: 'subscription_overflow',
  });
});

it('lists keys by pattern up to a limit, and reports the lifetime of a key', async () => {
  const { driver } = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(driver, {});
  for (const name of ['a:1', 'a:2', 'a:3', 'b:1']) await client.set(name, 'x');
  await client.set('t', 'x', { ttlMs: 60_000 });
  expect((await client.keys('a:*')).toSorted()).toEqual(['a:1', 'a:2', 'a:3']);
  expect(await client.keys('a:*', { limit: 3 })).toHaveLength(3);
  expect(await client.keys('a:*', { limit: 2, partial: true })).toHaveLength(2);
  const truncated: unknown = await client
    .keys('a:*', { limit: 2 })
    .catch((error: unknown) => error);
  expect(TinfraError.is(truncated)).toBe(true);
  expect(truncated).toMatchObject({ code: 'keys_truncated' });
  expect(await client.keys('none*')).toEqual([]);
  expect(await client.keys()).toHaveLength(5);
  const left = await client.ttl('t');
  expect(left).toBeGreaterThan(59_000);
  expect(left).toBeLessThanOrEqual(60_000);
  expect(await client.ttl('a:1')).toBeNull();
  expect(await client.ttl('missing')).toBeUndefined();
});

it('rejects an invalid pattern, limit, ttl key or database before the driver is called', async () => {
  const { driver, log } = memoryKeyValueDriver();
  await using typed = await drivers.keyValueClient(driver, {});
  const client: {
    keys(pattern?: unknown, options?: unknown): Promise<unknown>;
    ttl(key: unknown): Promise<unknown>;
    database(database: unknown): Promise<unknown>;
  } = typed;
  await expect(client.keys(1)).rejects.toThrow('pattern');
  for (const limit of [0, -1, 1.5, Number.NaN, '5'])
    await expect(client.keys('*', { limit })).rejects.toThrow('limit');
  await expect(client.keys('*', { partial: 'yes' })).rejects.toThrow('partial');
  await expect(client.ttl('')).rejects.toThrow('non-empty string');
  for (const database of [-1, 1.5, Number.NaN, '1', undefined])
    await expect(client.database(database)).rejects.toThrow('database must be a whole number');
  expect(log.connects).toBe(1);
});

it('reads several logical databases at once and closes them with the client', async () => {
  const { driver, log } = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(driver, {});
  const one = await client.database(1);
  const two = await client.database(2);
  await client.set('k', 'zero');
  await one.set('k', 'one');
  await two.set('k', 'two', { ttlMs: 30_000 });
  expect([await client.get('k'), await one.get('k'), await two.get('k')]).toEqual([
    'zero',
    'one',
    'two',
  ]);
  expect(await one.ttl('k')).toBeNull();
  expect(await two.ttl('k')).toBeGreaterThan(0);
  expect(await client.keys('*')).toEqual(['k']);
  expect(await (await one.database(0)).get('k')).toBe('zero');
  await one[Symbol.asyncDispose]();
  await client[Symbol.asyncDispose]();
  await client[Symbol.asyncDispose]();
  expect(log.connects).toBe(4);
  expect(log.closes).toBe(4);
});

it('opens one connection per database number and closes them all with the client', async () => {
  const { driver, log } = memoryKeyValueDriver();
  const client = await drivers.keyValueClient(driver, {});
  const [a, b] = await Promise.all([client.database(1), client.database(1)]);
  const c = await client.database(1);
  await client.database(2);
  // Three callers of database 1, one of database 2: the client, database 1 and database 2.
  expect(log.connects).toBe(3);
  // One caller releasing its handle does not close the connection the others still use.
  await a[Symbol.asyncDispose]();
  await a[Symbol.asyncDispose]();
  expect(log.closes).toBe(0);
  await b.set('k', 'v');
  expect(await c.get('k')).toBe('v');
  // The last holder closes it, and the next call opens a fresh connection.
  await b[Symbol.asyncDispose]();
  expect(log.closes).toBe(0);
  await c[Symbol.asyncDispose]();
  expect(log.closes).toBe(1);
  const again = await client.database(1);
  await again.set('k', 'v');
  expect(log.connects).toBe(4);
  await client[Symbol.asyncDispose]();
  expect(log.closes).toBe(4);
});

it('refuses a database number the store rejects, and leaves no connection open', async () => {
  const { driver, log } = memoryKeyValueDriver();
  await using client = await drivers.keyValueClient(driver, {});
  await expect(client.database(9)).rejects.toThrow('out of range');
  expect(log.connects).toBe(2);
  expect(log.closes).toBe(1);
});

it('refuses a database on a store without numbered databases', async () => {
  const { driver, log } = memoryKeyValueDriver(undefined, false);
  await using client = await drivers.keyValueClient(driver, {});
  await expect(client.database(1)).rejects.toThrow('This store has no numbered databases');
  // Refused before a connection is opened for it.
  expect(log.connects).toBe(1);
});

/** The memory driver, with `opening` run before every connection after the client's own. */
function held(opening: (signal: AbortSignal) => Promise<void>) {
  const memory = memoryKeyValueDriver();
  let connects = 0;
  const driver: typeof memory.driver = {
    async connect(outputs, options) {
      if ((connects += 1) > 1) await opening(options.signal);
      return memory.driver.connect(outputs, options);
    },
  };
  return { ...memory, driver };
}

const aborted = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });

/** What a `database(n)` call ends with, without leaving it pending or unhandled. */
const outcome = (call: Promise<unknown>) =>
  call.then(
    () => 'a client',
    (error: unknown) => String(error),
  );

it.each([
  ['a driver that stops when its signal aborts', true],
  ['a driver that connects all the same', false],
])('closes while database(n) is connecting with %s, and gives it no client', async (_n, stops) => {
  const stop = gate();
  const { driver, log } = held((signal) =>
    Promise.race([stop.pass(), ...(stops ? [aborted(signal)] : [])]),
  );
  const client = await drivers.keyValueClient(driver, {});
  const derived = outcome(client.database(1));
  await stop.entered;
  let closed = false;
  const closing = client[Symbol.asyncDispose]().then(() => (closed = true));
  await drain();
  const closedWhileConnecting = closed;
  stop.release();
  await closing;
  expect(closedWhileConnecting).toBe(stops);
  expect(await derived).toContain('The key-value client is closed');
  expect(log.closes).toBe(log.connects);
});

it('closes while database(n) is selecting, and gives it no client', async () => {
  const memory = memoryKeyValueDriver();
  const stop = gate();
  const driver: typeof memory.driver = {
    async connect(outputs, options) {
      const connection = await memory.driver.connect(outputs, options);
      return {
        ...connection,
        async select(database: number) {
          await stop.pass();
          await connection.select(database);
        },
      };
    },
  };
  const client = await drivers.keyValueClient(driver, {});
  const derived = outcome(client.database(1));
  await stop.entered;
  let closed = false;
  const closing = client[Symbol.asyncDispose]().then(() => (closed = true));
  await drain();
  const closedWhileSelecting = closed;
  stop.release();
  await closing;
  expect(closedWhileSelecting).toBe(true);
  expect(await derived).toContain('The key-value client is closed');
  expect(memory.log.closes).toBe(memory.log.connects);
});

it('keeps the closing as the cause when SELECT then rejects and its connection fails to close', async () => {
  const memory = memoryKeyValueDriver();
  const stop = gate();
  let connects = 0;
  const driver: typeof memory.driver = {
    async connect(outputs, options) {
      const connection = await memory.driver.connect(outputs, options);
      if ((connects += 1) === 1) return connection;
      return {
        ...connection,
        async select() {
          await stop.pass();
          throw new Error('ERR connection lost');
        },
        async [Symbol.asyncDispose]() {
          stop.release();
          await connection[Symbol.asyncDispose]();
          throw new Error('close failed');
        },
      };
    },
  };
  const client = await drivers.keyValueClient(driver, {});
  const derived = client.database(1).then(
    () => 'a client',
    (error: unknown) => error,
  );
  await stop.entered;
  const closing = client[Symbol.asyncDispose]();
  await drain();
  stop.release();
  await closing;
  expect(await derived).toMatchObject({
    errors: [{ message: 'The key-value client is closed' }, { message: 'close failed' }],
  });
});

it('opens no database(n) on a client that is closing', async () => {
  const { driver, log, bus } = memoryKeyValueDriver();
  const stop = gate();
  bus.closing = () => stop.pass();
  const client = await drivers.keyValueClient(driver, {});
  await client.subscribe(['orders']);
  const closing = client[Symbol.asyncDispose]();
  await stop.entered;
  const derived = outcome(client.database(1));
  await drain();
  stop.release();
  await closing;
  expect(await derived).toContain('The key-value client is closed');
  expect(log.connects).toBe(1);
  expect(log.closes).toBe(1);
});

it('keeps the refusal of the store when closing that connection fails too', async () => {
  const memory = memoryKeyValueDriver();
  let connects = 0;
  const driver: typeof memory.driver = {
    async connect(outputs, options) {
      const connection = await memory.driver.connect(outputs, options);
      if ((connects += 1) === 1) return connection;
      return {
        ...connection,
        async [Symbol.asyncDispose]() {
          await connection[Symbol.asyncDispose]();
          throw new Error('close failed');
        },
      };
    },
  };
  await using client = await drivers.keyValueClient(driver, {});
  await expect(client.database(9)).rejects.toMatchObject({
    errors: [{ message: 'ERR DB index is out of range' }, { message: 'close failed' }],
  });
  expect(memory.log.closes).toBe(1);
});
