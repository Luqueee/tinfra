import type { ChannelMessage } from '../../../../src/runtime/databases';
import type { KeyValueConnection, KeyValueDriver } from '../../../../src/runtime';

type Entry = { value: string; expiresAt: number | undefined };

const glob = (pattern: string) =>
  new RegExp(
    `^${pattern
      .replaceAll(/[.+^${}()|[\]\\]/g, '\\$&')
      .replaceAll('*', '.*')
      .replaceAll('?', '.')}$`,
    's',
  );

type Listener = {
  pattern: string;
  send: (message: ChannelMessage) => void;
  lose: (error: Error) => void;
};

/** Publish/subscribe shared by every connection of one memory store. */
function memoryBus() {
  const listeners = new Set<Listener>();
  const state = {
    /** Subscribers closed by their subscriptions. */
    closed: 0,
    /** Resolves before a subscription is confirmed. */
    confirm: async () => {},
    closing: async () => {},
    /** Breaks every subscriber, as a restarted server does. */
    disconnect() {
      for (const { lose } of listeners) lose(new Error('connection reset'));
      listeners.clear();
    },
  };
  const commands: Required<Pick<KeyValueConnection, 'publish' | 'channels' | 'subscribe'>> = {
    publish: async (channel, message) => {
      const matching = [...listeners].filter((item) => glob(item.pattern).test(channel));
      for (const item of matching) item.send({ channel, message });
      return matching.length;
    },
    channels: async (pattern) => [
      ...new Set(
        [...listeners]
          .map((item) => item.pattern)
          .filter((name) => !/[*?]/.test(name) && glob(pattern).test(name)),
      ),
    ],
    async subscribe(names, send, lose) {
      const mine = names.map((pattern) => ({ pattern, send, lose }));
      for (const item of mine) listeners.add(item);
      await state.confirm();
      return {
        close: async () => {
          state.closed += 1;
          for (const item of mine) listeners.delete(item);
          await state.closing();
        },
      };
    },
  };
  return { commands, state, listeners };
}

/** The database one connection acts on: 0 until it selects another, 0..8 existing. */
function view(store: Map<string, Entry>, databases: Map<number, Map<string, Entry>>) {
  let selected = store;
  const current = () => selected;
  return {
    current,
    live: (key: string) => {
      const entry = selected.get(key);
      if (entry?.expiresAt !== undefined && entry.expiresAt <= Date.now()) selected.delete(key);
      return selected.get(key);
    },
    select: async (database: number) => {
      if (database > 8) throw new Error('ERR DB index is out of range');
      selected =
        databases.get(database) ?? databases.set(database, new Map()).get(database) ?? store;
    },
  };
}

/** The commands of one connection over the keys it sees. */
function keys({ live, current }: ReturnType<typeof view>) {
  const commands: Pick<KeyValueConnection, 'get' | 'set' | 'delete' | 'exists' | 'scan' | 'ttl'> = {
    get: async (key) => live(key)?.value,
    async set(key, value, { ttlMs }) {
      current().set(key, {
        value,
        expiresAt: ttlMs === undefined ? undefined : Date.now() + ttlMs,
      });
    },
    delete: async (key) => live(key) !== undefined && current().delete(key),
    exists: async (key) => live(key) !== undefined,
    scan: async (pattern, limit) =>
      [...current().keys()]
        .filter((key) => live(key) !== undefined && glob(pattern).test(key))
        .slice(0, limit),
    async ttl(key) {
      const entry = live(key);
      if (!entry) return -2;
      return entry.expiresAt === undefined ? -1 : entry.expiresAt - Date.now();
    },
  };
  return commands;
}

/**
 * A driver over Maps: the second implementation that proves the key-value port. `store` is
 * database 0; `numbered: false` makes a store without numbered databases, and 0..8 exist otherwise.
 */
export function memoryKeyValueDriver(store = new Map<string, Entry>(), numbered = true) {
  const bus = memoryBus();
  const log = { connects: 0, closes: 0, failWith: undefined as Error | undefined };
  const databases = new Map<number, Map<string, Entry>>([[0, store]]);
  const driver: KeyValueDriver<Required<KeyValueConnection>> = {
    async connect(_outputs, { signal }) {
      signal.throwIfAborted();
      if (log.failWith) throw log.failWith;
      log.connects += 1;
      let open = true;
      const seen = view(store, databases);
      const connection: Required<KeyValueConnection> = {
        ...keys(seen),
        ...bus.commands,
        select: seen.select,
        async [Symbol.asyncDispose]() {
          if (!open) return;
          open = false;
          log.closes += 1;
        },
      };
      // A driver whose types promise more than its store has: what the client says at run time.
      if (!numbered) Reflect.deleteProperty(connection, 'select');
      return connection;
    },
  };
  return { driver, log, store, bus: bus.state, listeners: bus.listeners };
}
