import { Effect, Result } from 'effect';
import type { EmbeddedError } from './errors';

/** The Promise edge: rejects with the typed error, or with `signal.reason` when aborted. */
export async function run<A>(
  program: Effect.Effect<A, EmbeddedError>,
  signal?: AbortSignal,
): Promise<A> {
  signal?.throwIfAborted();
  const result = await Effect.runPromise(
    Effect.result(program),
    signal ? { signal } : undefined,
  ).catch((error: unknown) => {
    signal?.throwIfAborted();
    throw error;
  });
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

/**
 * Shares one execution of `program` between concurrent and later callers and forgets a failed one.
 * The execution has its own fiber, so interrupting a caller only stops that caller's wait.
 */
export function once<A>(program: Effect.Effect<A, EmbeddedError>) {
  let pending: Promise<Result.Result<A, EmbeddedError>> | undefined;
  const forget = Effect.sync(() => {
    pending = undefined;
  });
  return Effect.suspend(() => {
    pending ??= Effect.runPromise(Effect.result(Effect.onError(program, () => forget)));
    const shared = pending;
    return Effect.flatMap(
      Effect.promise(() => shared),
      Effect.fromResult,
    );
  });
}
