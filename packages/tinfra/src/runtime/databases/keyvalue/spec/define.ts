import type { KeyValueConnection, KeyValueDriver } from '../driver';
import type { KeyValueDriverSpec } from './model';

/** A connection that has numbered databases, publish/subscribe, or both. */
type Numbered = KeyValueConnection & Required<Pick<KeyValueConnection, 'select'>>;
type Publishing = KeyValueConnection &
  Required<Pick<KeyValueConnection, 'publish' | 'channels' | 'subscribe'>>;

type SpecWithSelect<Conn> = Required<Pick<KeyValueDriverSpec<Conn>, 'select'>>;
type SpecWithPubsub<Conn> = Required<
  Pick<KeyValueDriverSpec<Conn>, 'publish' | 'channels' | 'subscribe'>
>;

/** The publish/subscribe commands of a technology that has them. */
function pubsub<Conn>(
  spec: KeyValueDriverSpec<Conn>,
  native: Conn,
): Pick<KeyValueConnection, 'publish' | 'channels' | 'subscribe'> {
  const { publish, channels, subscribe } = spec;
  return {
    ...(publish && {
      publish: (channel: string, message: string) => publish(native, channel, message),
    }),
    ...(channels && { channels: (pattern: string) => channels(native, pattern) }),
    ...(subscribe && {
      subscribe: (
        names: readonly string[],
        onMessage: Parameters<typeof subscribe>[2],
        onFailure: Parameters<typeof subscribe>[3],
      ) => subscribe(native, names, onMessage, onFailure),
    }),
  };
}

/**
 * Turns the spec of a technology into the driver the client uses.
 *
 * @typeParam Conn - The native connection of the technology.
 * @param spec - What the technology provides. Its `select`, and `publish` with `channels` and
 * `subscribe`, decide what the client of the driver offers.
 * @returns A driver whose connections delegate to the spec and close once.
 */
export function defineKeyValueDriver<Conn>(
  spec: KeyValueDriverSpec<Conn> & SpecWithSelect<Conn> & SpecWithPubsub<Conn>,
): KeyValueDriver<Numbered & Publishing>;
export function defineKeyValueDriver<Conn>(
  spec: KeyValueDriverSpec<Conn> & SpecWithPubsub<Conn>,
): KeyValueDriver<Publishing>;
export function defineKeyValueDriver<Conn>(
  spec: KeyValueDriverSpec<Conn> & SpecWithSelect<Conn>,
): KeyValueDriver<Numbered>;
export function defineKeyValueDriver<Conn>(spec: KeyValueDriverSpec<Conn>): KeyValueDriver;
export function defineKeyValueDriver<Conn>(spec: KeyValueDriverSpec<Conn>): KeyValueDriver {
  const { select } = spec;
  return {
    async connect(outputs, options) {
      const native = await spec.connect(outputs, options);
      let closing: Promise<void> | undefined;
      const connection: KeyValueConnection = {
        get: (key) => spec.get(native, key),
        set: (key, value, set) => spec.set(native, key, value, set),
        delete: (key) => spec.delete(native, key),
        exists: (key) => spec.exists(native, key),
        scan: (pattern, limit) => spec.scan(native, pattern, limit),
        ttl: (key) => spec.ttl(native, key),
        ...(select && { select: (database: number) => select(native, database) }),
        ...pubsub(spec, native),
        [Symbol.asyncDispose]: () => (closing ??= spec.close(native)),
      };
      return connection;
    },
  };
}
