import type { ChannelMessage, SetOptions } from '../driver';

/**
 * Everything one key-value technology provides. Tinfra validates keys and options, closes each
 * connection once and owns cancellation and lifecycle, so a technology is a value of this shape and
 * nothing else.
 *
 * @typeParam Conn - The native connection of the technology.
 * @remarks `signal` is only given to `connect`: cancelling an operation in flight is done by
 * closing the connection, which every operation must therefore tolerate.
 */
export interface KeyValueDriverSpec<Conn> {
  /** Stable lowercase name of the technology, used in messages. */
  readonly name: string;
  /**
   * Opens a native connection.
   *
   * @throws With a message that never includes the connection URL or credentials.
   */
  connect(
    outputs: Readonly<Record<string, string>>,
    options: { readonly signal: AbortSignal },
  ): Promise<Conn>;
  /** Closes a connection once; Tinfra never calls it twice. */
  close(connection: Conn): Promise<void>;
  /** The value of a key, or `undefined`. */
  get(connection: Conn, key: string): Promise<string | undefined>;
  /** Stores a value, replacing the previous one and its lifetime. */
  set(connection: Conn, key: string, value: string, options: SetOptions): Promise<void>;
  /** Removes a key; `true` when it existed. */
  delete(connection: Conn, key: string): Promise<boolean>;
  /** Whether a key exists. */
  exists(connection: Conn, key: string): Promise<boolean>;
  /** The keys matching a glob pattern: every one, or the first `limit` when given. */
  scan(connection: Conn, pattern: string, limit?: number): Promise<readonly string[]>;
  /** The milliseconds left of a key; `-1` when it has no lifetime and `-2` when it does not exist. */
  ttl(connection: Conn, key: string): Promise<number>;
  /** Switches the connection to a numbered logical database. Omit when the technology has none. */
  select?: (connection: Conn, database: number) => Promise<void>;
  /** Publishes a message; the number of subscribers that received it. Omit when the technology has no publish/subscribe. */
  publish?: (connection: Conn, channel: string, message: string) => Promise<number>;
  /** The active channels that match a glob pattern. Omit when the technology has no publish/subscribe. */
  channels?: (connection: Conn, pattern: string) => Promise<readonly string[]>;
  /**
   * Subscribes to channels or glob patterns on a connection of its own (a subscriber cannot run
   * other commands) and calls `onMessage` for each message; resolves once the store confirms.
   * Call `onFailure` if that connection is lost, and do not subscribe again: messages published
   * meanwhile are gone. Omit when the technology has no publish/subscribe.
   *
   * @returns `close` releases the subscriber's connection; Tinfra calls it once.
   */
  subscribe?: (
    connection: Conn,
    channels: readonly string[],
    onMessage: (message: ChannelMessage) => void,
    onFailure: (error: Error) => void,
  ) => Promise<{ readonly close: () => Promise<void> }>;
}
