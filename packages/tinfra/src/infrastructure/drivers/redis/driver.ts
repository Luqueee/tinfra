import { defineKeyValueDriver } from '../../../runtime/databases';
import type { ChannelMessage } from '../../../runtime/databases';
import type { Redis } from 'ioredis';
import { refused } from './errors';
import { loadRedis } from './loader';

/** A connection, and what releases each subscriber it opened until that release is done. */
type Connection = Redis & { readonly subscribers: Set<() => Promise<void>> };

async function connect(outputs: Readonly<Record<string, string>>, signal: AbortSignal) {
  const { Redis: Client } = await loadRedis();
  // No retries: a store that is not there fails the attempt instead of waiting for it.
  const client = new Client(outputs['url'] ?? '', {
    lazyConnect: true,
    retryStrategy: () => null,
    maxRetriesPerRequest: 0,
  });
  // Errors reach the caller through the rejected command; an unhandled event would crash the process.
  client.on('error', () => undefined);
  // The signal may outlive many connections, so the listener leaves with the attempt.
  const attempted = new AbortController();
  const cancelled = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
      signal: attempted.signal,
    }),
  );
  try {
    signal.throwIfAborted();
    await Promise.race([client.connect(), cancelled]);
    return Object.assign(client, { subscribers: new Set<() => Promise<void>>() });
  } catch {
    client.disconnect();
    throw refused();
  } finally {
    attempted.abort();
  }
}

/** `SCAN` may repeat a key between pages, so the keys are collected in a set; it stops at `limit`. */
async function scan(client: Redis, pattern: string, limit?: number): Promise<readonly string[]> {
  const keys = new Set<string>();
  let cursor = '0';
  do {
    const [next, page] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 1000);
    cursor = next;
    for (const key of page) keys.add(key);
    if (limit !== undefined && keys.size >= limit) break;
  } while (cursor !== '0');
  return limit === undefined ? [...keys] : [...keys].slice(0, limit);
}

/**
 * Closes the connection without `QUIT`: one behind a command the server never answers would never
 * be answered either. It resolves once the socket is gone, so a server that answers has read all it
 * was sent; `ioredis` destroys the socket of one that does not close its end.
 */
function release(client: Redis) {
  if (client.status === 'end') return Promise.resolve();
  return new Promise<void>((resolve) => {
    client.once('end', resolve);
    client.disconnect();
  });
}

/**
 * Releases a connection with the subscribers it opened. Every socket is told to close before any is
 * waited for, so servers that do not close their end cost one wait, not one each.
 */
async function close(client: Connection) {
  for (const drop of client.subscribers) void drop();
  await release(client);
  for (const drop of client.subscribers) await drop();
}

/** Whether a name is a glob pattern rather than a channel. */
const isPattern = (name: string) => /[*?[]/.test(name);

async function confirm(subscriber: Redis, channels: readonly string[]) {
  await subscriber.connect();
  const names = channels.filter((name) => !isPattern(name));
  const patterns = channels.filter(isPattern);
  if (names.length > 0) await subscriber.subscribe(...names);
  if (patterns.length > 0) await subscriber.psubscribe(...patterns);
}

async function subscribe(
  client: Connection,
  channels: readonly string[],
  onMessage: (message: ChannelMessage) => void,
  onFailure: (error: Error) => void,
) {
  // A subscriber cannot run other commands: it gets a connection of its own. It never reconnects,
  // so a lost one is reported instead of hiding the messages published meanwhile.
  const subscriber = client.duplicate();
  let released: Promise<void> | undefined;
  const drop = () =>
    (released ??= release(subscriber).then(() => void client.subscribers.delete(drop)));
  subscriber.on('error', () => undefined);
  subscriber.on('close', () => {
    if (!released) onFailure(new Error('The Redis subscriber was disconnected'));
  });
  subscriber.on('message', (channel: string, message: string) => onMessage({ channel, message }));
  subscriber.on('pmessage', (_pattern: string, channel: string, message: string) =>
    onMessage({ channel, message }),
  );
  client.subscribers.add(drop);
  await confirm(subscriber, channels).catch(drop);
  // Refused, or closed with its connection while the store was confirming: nobody gets it.
  if (released) {
    await released;
    throw refused();
  }
  return { close: drop };
}

/**
 * The key-value driver of the Redis protocol (RESP), so it serves Redis, Valkey, Dragonfly and KeyDB.
 *
 * Loads `ioredis` on use. It only uses commands those servers share.
 *
 * @example
 * ```ts
 * await using client = await drivers.keyValueClient(drivers.redis, { url: 'redis://127.0.0.1:6379' });
 * ```
 */
export const redisDriver = defineKeyValueDriver<Connection>({
  name: 'redis',
  connect: (outputs, { signal }) => connect(outputs, signal),
  close,
  get: async (client, key) => (await client.get(key)) ?? undefined,
  set: async (client, key, value, { ttlMs }) => {
    if (ttlMs === undefined) await client.set(key, value);
    else await client.set(key, value, 'PX', ttlMs);
  },
  delete: async (client, key) => (await client.del(key)) > 0,
  exists: async (client, key) => (await client.exists(key)) > 0,
  scan,
  publish: (client, channel, message) => client.publish(channel, message),
  channels: async (client, pattern) => (await client.pubsub('CHANNELS', pattern)).map(String),
  subscribe,
  // The reply already is the contract: -1 means no expiry and -2 no key.
  ttl: (client, key) => client.pttl(key),
  select: async (client, database) => {
    await client.select(database);
  },
});
