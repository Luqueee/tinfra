/** The options of a write. */
export interface SetOptions {
  /** The key expires after this many milliseconds; a whole number of at least 1. */
  readonly ttlMs?: number;
}

// Not exported, and what a subscription hands out: a project that exports an inferred message
// writes its structure, since no public entry names `ChannelMessage`.
type Delivery<M> = {
  /** The channel it was published to. */
  readonly channel: string;
  /** What was published, or what the `json` schema of the subscription made of it. */
  readonly message: M;
};

/** One message received on a channel. */
export type ChannelMessage<M = string> = Delivery<M>;

/**
 * Messages from the channels of a subscription. `receive` and one `for await` take them from the
 * same queue, in the order they arrived, one reader at a time; disposing it ends both and releases
 * its connection.
 */
export interface Subscription<M = string> extends AsyncIterable<Delivery<M>>, AsyncDisposable {
  /**
   * The next message.
   *
   * @param options - `timeoutMs` bounds the wait for a message to arrive (not its validation);
   * `signal` cancels this read. A read that is cancelled or times out takes nothing.
   * @returns The oldest message nobody has taken yet.
   * @throws The reason of `signal`, or an error with code `timeout`, `subscription_busy`,
   * `subscription_closed`, `subscription_overflow`, `subscription_disconnected` or
   * `message_invalid`; the last three end the subscription.
   */
  receive(options: {
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
  }): Promise<Delivery<M>>;
}

/** One open connection to a key-value store; disposing it closes the connection. */
export interface KeyValueConnection extends AsyncDisposable {
  /** The value of a key, or `undefined` when there is none. */
  get(key: string): Promise<string | undefined>;
  /** Stores a value, replacing any previous one and its lifetime. */
  set(key: string, value: string, options: SetOptions): Promise<void>;
  /** Removes a key; `true` when it existed. */
  delete(key: string): Promise<boolean>;
  /** Whether a key exists. */
  exists(key: string): Promise<boolean>;
  /** The keys that match a glob pattern (`*` and `?`): every one, or the first `limit` when given. */
  scan(pattern: string, limit?: number): Promise<readonly string[]>;
  /** The milliseconds left of a key; `-1` when it exists without a lifetime and `-2` when it does not exist. */
  ttl(key: string): Promise<number>;
  /**
   * Makes the commands of this connection act on numbered logical database `database`. Absent when
   * the store has no numbered databases.
   *
   * @throws If the store refuses the number; the message never includes the URL or credentials.
   */
  select?(database: number): Promise<void>;
  /** Publishes a message; resolves with how many subscribers received it. Absent when the store has no publish/subscribe. */
  publish?(channel: string, message: string): Promise<number>;
  /** The active channels that match a glob pattern. Absent when the store has no publish/subscribe. */
  channels?(pattern: string): Promise<readonly string[]>;
  /**
   * Subscribes to channels or glob patterns on a connection of its own and calls `onMessage` for
   * each message; resolves once the store confirms, so a message published next is delivered. It
   * calls `onFailure` if that connection is lost, and never subscribes again on its own. Absent
   * when the store has no publish/subscribe.
   *
   * @returns `close` releases the subscriber; it is called once.
   */
  subscribe?(
    channels: readonly string[],
    onMessage: (message: ChannelMessage) => void,
    onFailure: (error: Error) => void,
  ): Promise<{ readonly close: () => Promise<void> }>;
}

/**
 * How Tinfra talks to one key-value store. A technology is a value that implements this port; the
 * client imports no technology, so a driver can live outside this repository.
 *
 * @typeParam C - The connection it opens. The optional commands it declares as present are the ones
 * the client offers in its type.
 */
export interface KeyValueDriver<C extends KeyValueConnection = KeyValueConnection> {
  /**
   * Opens a connection to a running store.
   *
   * @param outputs - The outputs of the acquired resource, such as `url`.
   * @param options - `signal` aborts the connection attempt.
   * @returns The connection; the caller disposes it.
   * @throws With a message that never includes the connection URL or credentials.
   */
  connect(
    outputs: Readonly<Record<string, string>>,
    options: { readonly signal: AbortSignal },
  ): Promise<C>;
}
