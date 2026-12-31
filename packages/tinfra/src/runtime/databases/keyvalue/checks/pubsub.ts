import { deepStrictEqual, ok } from 'node:assert/strict';
import type { ChannelMessage, KeyValueConnection, KeyValueDriver } from '../driver';
import type { KeyValueConformanceOptions } from './model';
import { check, connected } from './connected';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls until `done`, failing instead of waiting forever. */
async function until(done: () => boolean | Promise<boolean>, what: string) {
  const deadline = Date.now() + 3000;
  while (!(await done())) {
    ok(Date.now() < deadline, `No ${what} within 3 s`);
    await wait(10);
  }
}

/** A subscriber that keeps what it receives and what it reports as lost. */
async function listen(connection: KeyValueConnection, channels: readonly string[]) {
  const received: ChannelMessage[] = [];
  const failures: Error[] = [];
  if (!connection.subscribe) throw new Error('The driver has no subscribe');
  const { close } = await connection.subscribe(
    channels,
    (message) => received.push(message),
    (error) => failures.push(error),
  );
  return { received, failures, close };
}

async function delivery(connection: KeyValueConnection, prefix: string) {
  const channel = `${prefix}a`;
  const subscriber = await listen(connection, [channel, `${prefix}p:*`]);
  try {
    deepStrictEqual(await connection.publish?.(channel, 'one'), 1);
    deepStrictEqual(await connection.publish?.(`${prefix}p:x`, 'two'), 1);
    deepStrictEqual(await connection.publish?.(`${prefix}other`, 'no'), 0);
    await until(() => subscriber.received.length >= 2, 'messages');
    deepStrictEqual(subscriber.received, [
      { channel, message: 'one' },
      { channel: `${prefix}p:x`, message: 'two' },
    ]);
  } finally {
    await subscriber.close();
  }
}

async function overlap(connection: KeyValueConnection, prefix: string) {
  const channel = `${prefix}both`;
  const subscriber = await listen(connection, [channel, `${prefix}bot*`]);
  try {
    await connection.publish?.(channel, 'twice');
    await until(() => subscriber.received.length >= 2, 'messages');
    deepStrictEqual(subscriber.received, [
      { channel, message: 'twice' },
      { channel, message: 'twice' },
    ]);
  } finally {
    await subscriber.close();
  }
}

async function listing(connection: KeyValueConnection, prefix: string) {
  const subscriber = await listen(connection, [`${prefix}listed`]);
  try {
    deepStrictEqual(await connection.channels?.(`${prefix}*`), [`${prefix}listed`]);
    deepStrictEqual(await connection.channels?.(`${prefix}none*`), []);
  } finally {
    await subscriber.close();
  }
}

async function closing(connection: KeyValueConnection, prefix: string) {
  const channel = `${prefix}end`;
  const subscriber = await listen(connection, [channel]);
  await subscriber.close();
  await until(async () => (await connection.publish?.(channel, 'late')) === 0, 'unsubscription');
  deepStrictEqual(subscriber.failures, []);
}

export function pubsub(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  const over = (name: string, run: (connection: KeyValueConnection, prefix: string) => unknown) =>
    check(name, () =>
      connected(driver, options, async (connection) => {
        await run(connection, options.prefix);
      }),
    );
  return [
    over('publishes to nobody and says so', async (connection, prefix) => {
      deepStrictEqual(await connection.publish?.(`${prefix}empty`, 'lost'), 0);
    }),
    over('delivers as soon as a subscription resolves, by channel and by pattern', delivery),
    over('delivers once for each of a channel and a pattern that match', overlap),
    over('lists the channels somebody is subscribed to', listing),
    over('stops delivering once closed, without reporting a failure', closing),
  ];
}

/** A store without publish/subscribe must not pretend: its connections offer none of the commands. */
export function withoutPubsub(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  return [
    check('offers no publish/subscribe', () =>
      connected(driver, options, async (connection) => {
        const offered = [
          typeof connection.publish,
          typeof connection.channels,
          typeof connection.subscribe,
        ];
        deepStrictEqual(offered, ['undefined', 'undefined', 'undefined']);
      }),
    ),
  ];
}
