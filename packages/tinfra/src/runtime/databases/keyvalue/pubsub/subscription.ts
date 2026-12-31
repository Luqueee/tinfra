import { Effect, Exit, Scope } from 'effect';
import type { ChannelMessage, Subscription } from '../driver';
import { TinfraError } from '../../../errors';
import { Queue } from './queue';
import { read } from './read';
import type { Decode, ReadOptions } from './read';

/** The push side of a subscription: a confirmed subscriber that `close` releases. */
export interface Subscriber {
  readonly close: () => Promise<void>;
}

/** What a subscription is built from. */
export interface SubscriptionSource {
  start(
    onMessage: (message: ChannelMessage) => void,
    onFailure: (error: Error) => void,
  ): Promise<Subscriber>;
  readonly decode: Decode;
  /** Aborted by the owner of the client; the reads reject with its reason. */
  readonly stopped: AbortSignal;
  /** Aborted as soon as the client is cancelled or disposed, after which nothing is handed out. */
  readonly closing: AbortSignal;
  /** The scope of the client, which closes the subscription with it. */
  readonly parent: Scope.Closeable;
}

/** The queue of a subscription and the two ways of letting its subscriber go. */
interface Held {
  readonly queue: Queue;
  /** Closes the subscriber of a broken subscription; disposing it reports how that went. */
  readonly abandon: () => void;
  readonly dispose: () => Promise<void>;
}

const disconnected = (cause: Error) =>
  new TinfraError(
    'subscription_disconnected',
    'The subscription lost its connection; messages may have been missed',
    { cause },
  );

/** Starts the subscriber, feeding the queue; a queue that breaks lets it go. */
function start(source: SubscriptionSource, queue: Queue, abandon: () => void) {
  return source.start(
    (message) => {
      if (!queue.push(message)) abandon();
    },
    (cause) => {
      queue.fail(disconnected(cause));
      abandon();
    },
  );
}

/** Starts the subscriber inside a scope of its own; the subscription ends when that scope or the owner does. */
async function hold(source: SubscriptionSource): Promise<Held> {
  const queue = new Queue();
  const scope = Scope.forkUnsafe(source.parent);
  let subscriber: Subscriber | undefined;
  let closing: Promise<void> | undefined;
  const release = () => (closing ??= subscriber?.close());
  const abandon = () => void release()?.catch(() => undefined);
  let disposing: Promise<void> | undefined;
  const dispose = () => (disposing ??= Effect.runPromise(Scope.close(scope, Exit.void)));
  const cancel = () => {
    queue.drop({ failure: source.stopped.reason });
    abandon();
  };
  const listening = Effect.acquireRelease(
    Effect.sync(() => source.stopped.addEventListener('abort', cancel, { once: true })),
    () => Effect.sync(() => source.stopped.removeEventListener('abort', cancel)),
  );
  const subscribed = Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => (subscriber = await start(source, queue, abandon)),
      catch: (error) => error,
    }),
    () =>
      Effect.sync(() => queue.drop('closed')).pipe(
        Effect.andThen(Effect.promise(async () => release())),
      ),
  );
  const held = listening.pipe(Effect.andThen(subscribed));
  await Effect.runPromise(Scope.provide(held, scope)).catch(async (error: unknown) => {
    await dispose();
    throw error;
  });
  // The client may have gone while the store was confirming: nobody gets a closed subscription.
  if (source.closing.aborted) {
    await dispose();
    source.closing.throwIfAborted();
  }
  // It may have broken before the store confirmed, when there was nothing to release yet.
  if (queue.end !== undefined) abandon();
  return { queue, abandon, dispose };
}

const busy = (why: string) => new TinfraError('subscription_busy', why);

/** A timer cannot wait longer than this. */
const longest = 2_147_483_647;

function checkReceive(options: ReadOptions) {
  const { timeoutMs, signal } = options;
  if (!Number.isInteger(timeoutMs) || Number(timeoutMs) < 1 || Number(timeoutMs) > longest)
    throw new TinfraError('invalid_options', `timeoutMs must be from 1 to ${longest}`);
  if (signal !== undefined && !(signal instanceof AbortSignal))
    throw new TinfraError('invalid_options', 'signal must be an AbortSignal');
}

/** The readers of a subscription: one at a time takes from the head of its queue. */
function readers({ queue, abandon, dispose }: Held, decode: Decode): Subscription<unknown> {
  let reading = false;
  let iterated = false;
  const next = async (options: ReadOptions) => {
    if (reading) throw busy('Another read of this subscription is pending');
    reading = true;
    try {
      return await read(queue, decode, options);
    } finally {
      reading = false;
      // A broken subscription keeps no subscriber.
      if (queue.end !== undefined) abandon();
    }
  };
  const close = () => {
    queue.drop('closed');
    return dispose();
  };
  return {
    async receive(options) {
      checkReceive(options);
      if (iterated && queue.end !== 'closed') throw busy('An iterator owns this subscription');
      const message = await next(options);
      if (message) return message;
      throw new TinfraError('subscription_closed', 'The subscription is closed');
    },
    [Symbol.asyncIterator]() {
      if (iterated) throw busy('A subscription can be iterated once');
      if (reading) throw busy('Another read of this subscription is pending');
      iterated = true;
      return {
        async next() {
          const message = await next({});
          return message ? { done: false, value: message } : { done: true, value: undefined };
        },
        async return() {
          await close();
          return { done: true, value: undefined };
        },
      };
    },
    [Symbol.asyncDispose]: close,
  };
}

/**
 * Builds a {@link Subscription} over a push-style subscriber.
 *
 * @param source - How to start it, how to read its messages and what closes it.
 * @returns The subscription, once the store confirms it.
 */
export async function openSubscription(source: SubscriptionSource): Promise<Subscription<unknown>> {
  return readers(await hold(source), source.decode);
}
