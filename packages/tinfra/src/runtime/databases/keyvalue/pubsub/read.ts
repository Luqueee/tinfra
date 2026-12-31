import { Deferred, Effect, Result } from 'effect';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ChannelMessage } from '../driver';
import { TinfraError } from '../../../errors';
import { MessageError } from '../errors';
import type { Queue } from './queue';

/** Turns a queued message into what the reader gets. */
export type Decode = (
  message: ChannelMessage,
) => Effect.Effect<ChannelMessage<unknown>, MessageError>;

/** The place of an issue, never what was found there. */
const where = (issue: StandardSchemaV1.Issue) =>
  issue.path?.map((part) => (typeof part === 'object' ? part.key : part));

/** Our own issues: the text of a validator may quote the value it rejected. */
function invalid(channel: string, found: readonly StandardSchemaV1.Issue[]) {
  const issues = found.map((issue) => {
    const path = where(issue);
    return { message: 'The value does not match the schema', ...(path && { path }) };
  });
  const places = issues.map(({ path }) => path?.map(String).join('.') || '(root)');
  const problem = `does not match its schema at ${[...new Set(places)].join(', ')}`;
  return new MessageError(channel, problem, issues);
}

/** Messages as published, or parsed as JSON and validated by `schema`. No error quotes the payload. */
export function decoder(schema: StandardSchemaV1 | undefined): Decode {
  if (!schema) return (message) => Effect.succeed(message);
  return ({ channel, message }) =>
    Effect.gen(function* () {
      const value = yield* Effect.try({
        try: (): unknown => JSON.parse(message),
        catch: () => new MessageError(channel, 'is not valid JSON'),
      });
      const result = yield* Effect.tryPromise({
        try: async () => schema['~standard'].validate(value),
        catch: () => new MessageError(channel, 'made its schema fail'),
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
  const deadline = performance.now() + (timeoutMs ?? Number.POSITIVE_INFINITY);
  const waited =
    timeoutMs === undefined
      ? queue.arrival
      : Effect.raceFirst(queue.arrival, Effect.sleep(timeoutMs));
  const decoded = Effect.suspend(() => {
    const head = queue.head();
    // The arrival stamp decides, not which callback a busy event loop happened to run first.
    if (head && head.at <= deadline)
      return Effect.raceFirst(
        decode(head.message),
        Deferred.await(queue.dropped).pipe(Effect.as(undefined)),
      );
    if (!head && queue.end !== undefined) return Effect.succeed(undefined);
    const late = `No message arrived within ${timeoutMs} ms`;
    return Effect.fail(new TinfraError('timeout', late));
  });
  return waited.pipe(Effect.andThen(decoded));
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
  if (Result.isFailure(result)) {
    // Only a failure of the program gets here, never the reason of a signal. A message that cannot
    // be read ends the subscription instead of being skipped.
    if (result.failure.code === 'message_invalid') queue.drop({ failure: result.failure });
    throw result.failure;
  }
  if (result.success !== undefined && queue.head() !== undefined) {
    queue.take();
    return result.success;
  }
  if (typeof queue.end === 'object') throw queue.end.failure;
  return undefined;
}
