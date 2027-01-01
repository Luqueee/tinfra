import { Effect, Result } from 'effect';

/** Runs an Effect and rejects with the original failure, not a wrapper around it. */
export async function run<A>(program: Effect.Effect<A, unknown>): Promise<A> {
  const outcome = await Effect.runPromise(Effect.result(program));
  if (Result.isFailure(outcome)) throw outcome.failure;
  return outcome.success;
}

/** An async operation as an Effect that fails with whatever it rejected with. */
export function attempt<A>(operation: () => Promise<A>): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: operation, catch: (error) => error });
}

/** Fails with the reason of `signal` as soon as it aborts, and stops waiting for `effect`. */
export function cancellable<A>(
  effect: Effect.Effect<A, unknown>,
  signal: AbortSignal,
): Effect.Effect<A, unknown> {
  const aborted = Effect.callback<never, unknown>((resume) => {
    const abort = () => resume(Effect.fail(signal.reason));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    return Effect.sync(() => signal.removeEventListener('abort', abort));
  });
  return Effect.raceFirst(aborted, effect);
}
