import { deepStrictEqual, ok, rejects } from 'node:assert/strict';
import type { KeyValueConnection, KeyValueDriver, Subscription } from './driver';

/** What the store under test needs. */
export interface KeyValueConformanceOptions {
  /** The outputs of the running store, such as `url`. */
  readonly outputs: Readonly<Record<string, string>>;
  /** Every key the suite touches starts with it, and the suite removes them; use one nobody else uses. */
  readonly prefix: string;
  /** Set to `false` for a technology without publish/subscribe, which skips those checks. Default `true`. */
  readonly pubsub?: boolean;
  /** Set to `false` for a technology without numbered databases, which skips those checks. Default `true`. */
  readonly databases?: boolean;
}

/** One check of the conformance suite. */
export interface KeyValueConformanceCheck {
  readonly name: string;
  /** Rejects when the driver breaks the contract. */
  run(): Promise<void>;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function connected(
  driver: KeyValueDriver,
  options: KeyValueConformanceOptions,
  use: (connection: KeyValueConnection, key: (name: string) => string) => Promise<void>,
) {
  await using connection = await driver.connect(options.outputs, {
    signal: new AbortController().signal,
  });
  const key = (name: string) => `${options.prefix}${name}`;
  try {
    await use(connection, key);
  } finally {
    for (const name of await connection.scan(`${options.prefix}*`)) await connection.delete(name);
  }
}

const check = (name: string, run: KeyValueConformanceCheck['run']) => ({ name, run });

function values(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  return [
    check('stores and reads values of any shape', () =>
      connected(driver, options, async (connection, key) => {
        for (const [index, value] of ['', 'ñ ✓ 日本', 'a\nb\r\n', 'x'.repeat(10_000)].entries()) {
          await connection.set(key(`v${index}`), value, {});
          deepStrictEqual(await connection.get(key(`v${index}`)), value);
        }
      }),
    ),
    check('reports a missing key as undefined and overwrites an existing one', () =>
      connected(driver, options, async (connection, key) => {
        deepStrictEqual(await connection.get(key('missing')), undefined);
        deepStrictEqual(await connection.exists(key('missing')), false);
        await connection.set(key('a'), '1', {});
        await connection.set(key('a'), '2', {});
        deepStrictEqual(await connection.get(key('a')), '2');
        deepStrictEqual(await connection.exists(key('a')), true);
      }),
    ),
    check('deletes a key and says whether it existed', () =>
      connected(driver, options, async (connection, key) => {
        await connection.set(key('a'), '1', {});
        deepStrictEqual(await connection.delete(key('a')), true);
        deepStrictEqual(await connection.delete(key('a')), false);
        deepStrictEqual(await connection.get(key('a')), undefined);
      }),
    ),
    check('scans the keys that match a pattern', () =>
      connected(driver, options, async (connection, key) => {
        for (const name of ['a:1', 'a:2', 'b:1']) await connection.set(key(name), 'x', {});
        deepStrictEqual((await connection.scan(key('a:*'))).toSorted(), [key('a:1'), key('a:2')]);
        deepStrictEqual(await connection.scan(key('none:*')), []);
      }),
    ),
    check('stops a scan at its limit', () =>
      connected(driver, options, async (connection, key) => {
        for (const name of ['1', '2', '3', '4']) await connection.set(key(`l:${name}`), 'x', {});
        deepStrictEqual((await connection.scan(key('l:*'), 2)).length, 2);
        deepStrictEqual((await connection.scan(key('l:*'), 10)).length, 4);
      }),
    ),
  ];
}

function lifetimes(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  return [
    check('reports the lifetime of a key, -1 without one and -2 without the key', () =>
      connected(driver, options, async (connection, key) => {
        await connection.set(key('a'), '1', { ttlSeconds: 100 });
        const left = await connection.ttl(key('a'));
        ok(left >= 1 && left <= 100, `Unexpected ttl ${String(left)}`);
        await connection.set(key('a'), '1', {});
        deepStrictEqual(await connection.ttl(key('a')), -1);
        deepStrictEqual(await connection.ttl(key('missing')), -2);
      }),
    ),
    check('expires a key after its lifetime', () =>
      connected(driver, options, async (connection, key) => {
        await connection.set(key('a'), '1', { ttlSeconds: 1 });
        await wait(1500);
        deepStrictEqual(await connection.get(key('a')), undefined);
      }),
    ),
  ];
}

function numbered(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  return [
    check('keeps the keys of each numbered database apart', () =>
      connected(driver, options, async (connection, key) => {
        await using other = await driver.connect(options.outputs, {
          signal: new AbortController().signal,
        });
        if (!other.select) throw new Error('The driver has no select');
        await other.select(1);
        try {
          await other.set(key('db'), 'one', {});
          deepStrictEqual(await connection.get(key('db')), undefined);
          deepStrictEqual(await other.get(key('db')), 'one');
          await rejects(other.select(1_000_000));
        } finally {
          await other.delete(key('db'));
        }
      }),
    ),
  ];
}

function subscribed(connection: KeyValueConnection, channels: readonly string[]) {
  if (!connection.subscribe) throw new Error('The driver has no subscribe');
  return connection.subscribe(channels);
}

/** The next message of a subscription, failing instead of waiting forever. */
async function nextMessage(subscription: Subscription) {
  const iterator = subscription[Symbol.asyncIterator]();
  return {
    next: async () => {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('No message within 3 s')), 3000);
      });
      try {
        const result = await Promise.race([iterator.next(), timeout]);
        if (result.done) throw new Error('The subscription ended');
        return result.value;
      } finally {
        clearTimeout(timer);
      }
    },
    end: async () => (await iterator.next()).done === true,
  };
}

function pubsub(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  const channel = (name: string) => `${options.prefix}${name}`;
  return [
    check('publishes to nobody and says so', () =>
      connected(driver, options, async (connection) => {
        deepStrictEqual(await connection.publish?.(channel('empty'), 'lost'), 0);
      }),
    ),
    check('delivers to a subscription as soon as it resolves, by channel and by pattern', () =>
      connected(driver, options, async (connection) => {
        await using subscription = await subscribed(connection, [
          channel('a'),
          `${options.prefix}p:*`,
        ]);
        const reader = await nextMessage(subscription);
        deepStrictEqual(await connection.publish?.(channel('a'), 'one'), 1);
        deepStrictEqual(await connection.publish?.(channel('p:x'), 'two'), 1);
        deepStrictEqual(await connection.publish?.(channel('other'), 'no'), 0);
        deepStrictEqual(await reader.next(), { channel: channel('a'), message: 'one' });
        deepStrictEqual(await reader.next(), { channel: channel('p:x'), message: 'two' });
      }),
    ),
    check('lists the channels somebody is subscribed to', () =>
      connected(driver, options, async (connection) => {
        await using subscription = await subscribed(connection, [channel('listed')]);
        ok(subscription);
        deepStrictEqual(await connection.channels?.(channel('*')), [channel('listed')]);
        deepStrictEqual(await connection.channels?.(channel('none*')), []);
      }),
    ),
    check('ends the iteration when the subscription is disposed', () =>
      connected(driver, options, async (connection) => {
        const subscription = await subscribed(connection, [channel('end')]);
        const reader = await nextMessage(subscription);
        await subscription[Symbol.asyncDispose]();
        ok(await reader.end());
        await subscription[Symbol.asyncDispose]();
      }),
    ),
  ];
}

/**
 * The checks every {@link KeyValueDriver} must pass: values of any shape, missing keys, overwrite,
 * delete, pattern scans, lifetimes, numbered databases (unless `databases: false`),
 * publish/subscribe (unless `pubsub: false`), a connection attempt that is already cancelled, and a
 * connection that closes twice.
 *
 * @param driver - The driver under test.
 * @param options - A running store and a key prefix the suite may use and clean.
 * @returns Checks to run one by one from your test runner; they need the store in `options`.
 * @example
 * ```ts
 * for (const check of conformance.keyValue(driver, { outputs, prefix: 'tinfra:conf:' }))
 *   it(check.name, () => check.run());
 * ```
 */
export function runKeyValueDriverConformance(
  driver: KeyValueDriver,
  options: KeyValueConformanceOptions,
): readonly KeyValueConformanceCheck[] {
  return [
    ...values(driver, options),
    ...lifetimes(driver, options),
    ...(options.databases === false ? [] : numbered(driver, options)),
    ...(options.pubsub === false ? [] : pubsub(driver, options)),
    {
      name: 'refuses to connect once cancelled',
      run: () => rejects(driver.connect(options.outputs, { signal: AbortSignal.abort() })),
    },
    {
      name: 'closes a connection twice without failing',
      async run() {
        const connection = await driver.connect(options.outputs, {
          signal: new AbortController().signal,
        });
        await connection[Symbol.asyncDispose]();
        await connection[Symbol.asyncDispose]();
      },
    },
  ];
}
