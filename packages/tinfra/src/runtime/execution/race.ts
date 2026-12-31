import { Effect } from 'effect';

/** Settles with the first of the promises, or fails with the signal's reason when it aborts first. */
export function race<T>(promises: readonly Promise<T>[], signal: AbortSignal) {
  const cancelled = Effect.callback<never, unknown>((resume) => {
    if (signal.aborted) {
      resume(Effect.fail(signal.reason));
      return Effect.void;
    }
    const abort = () => resume(Effect.fail(signal.reason));
    signal.addEventListener('abort', abort, { once: true });
    return Effect.sync(() => signal.removeEventListener('abort', abort));
  });
  return Effect.raceAllFirst([
    ...promises.map((promise) =>
      Effect.tryPromise({ try: () => promise, catch: (error) => error }),
    ),
    cancelled,
  ]);
}
