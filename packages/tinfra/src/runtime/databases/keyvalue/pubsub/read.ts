import { Deferred, Effect, Result } from 'effect';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ChannelMessage } from '../driver';
import { KeyValueError, MessageError } from '../errors';
import type { Queue } from './queue';

/** Turns a queued message into what the reader gets. */
export type Decode = (
  message: ChannelMessage,
) => Effect.Effect<ChannelMessage<unknown>, MessageError>;

/** A path says where, never what was found there. */
const where = (issue: StandardSchemaV1.Issue) =>
  (issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.') ||
  '(root)';

function invalid(channel: string, issues: readonly StandardSchemaV1.Issue[]) {
  const found = issues.map((issue) => ({ path: where(issue) }));
  const paths = [...new Set(found.map(({ path }) => path))].join(', ');
  return new MessageError(channel, found, `does not match its schema at ${paths}`);
}

/** Messages as published, or parsed as JSON and validated by `schema`. No error quotes the payload. */
export function decoder(schema: StandardSchemaV1 | undefined): Decode {
  if (!schema) return (message) => Effect.succeed(message);
  return ({ channel, message }) =>
    Effect.gen(function* () {
      const value = yield* Effect.try({
        try: (): unknown => JSON.parse(message),
        catch: () => new MessageError(channel, [], 'is not valid JSON'),
      });
      const result = yield* Effect.tryPromise({
        try: async () => schema['~standard'].validate(value),
        catch: () => new MessageError(channel, [], 'made its schema fail'),
      });
      if (result.issues) return yield* Effect.fail(invalid(channel, result.issues));
      return { channel, message: result.value };
    });
}

/** How long one read may wait and what may cancel it. */
export interface ReadOptions {
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

/** Waits for a message and decodes it, without taking it. `undefined` when the queue was dropped or closed. */
function upcoming(queue: Queue, decode: Decode, timeoutMs: number | undefined) {
  const arrival =
    timeoutMs === undefined
      ? queue.arrival
      : Effect.timeoutOrElse(queue.arrival, {
          duration: timeoutMs,
          orElse: () =>
            Effect.fail(new KeyValueError('timeout', `No message arrived within ${timeoutMs} ms`)),
        });
  const decoded = Effect.suspend(() => {
    const head = queue.head();
    if (!head) return Effect.succeed(undefined);
    return Effect.raceFirst(decode(head), Deferred.await(queue.dropped).pipe(Effect.as(undefined)));
  });
  return arrival.pipe(Effect.andThen(decoded));
}

/**
 * One read: waits for the message at the head, decodes it and only then takes it, so a cancelled,
 * late or failed read leaves it where it was.
 *
 * @returns The message, or `undefined` when the subscription was closed by its owner.
 */
export async function read(
  queue: Queue,
  decode: Decode,
  { timeoutMs, signal }: ReadOptions,
): Promise<ChannelMessage<unknown> | undefined> {
  signal?.throwIfAborted();
  const program = Effect.result(upcoming(queue, decode, timeoutMs));
  const result = await Effect.runPromise(program, signal && { signal }).catch((error: unknown) => {
    signal?.throwIfAborted();
    throw error;
  });
  // The one commit point: a caller that cancelled before it takes nothing, and after it nothing is taken back.
  signal?.throwIfAborted();
  if (Result.isFailure(result)) throw result.failure;
  if (result.success !== undefined && queue.head() !== undefined) {
    queue.take();
    return result.success;
  }
  if (typeof queue.end === 'object') throw queue.end.failure;
  return undefined;
}
