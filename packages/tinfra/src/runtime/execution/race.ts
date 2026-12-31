import { Effect } from 'effect';

/** What a start knows of the time it has. */
export interface Startup<F> {
  /** Aborts when the time is over; absent when nothing bounds the start. */
  readonly expired?: AbortSignal;
  /** Fails once the time is over, also before a blocked event loop lets the timer run. */
  readonly inTime: Effect.Effect<void, F>;
}

export const unbounded: Startup<never> = { inTime: Effect.void };

/**
 * Runs a start within `ms`. On expiry `expire` says what it failed with: `expired` aborts with it,
 * so nothing of the start waits on work that may never settle. The start runs `inTime` before it
 * takes what it got any further.
 */
export function bounded<A, E, F>(
  ms: number,
  start: (startup: Required<Startup<F>>) => Effect.Effect<A, E>,
  expire: (ms: number) => F,
): Effect.Effect<A, E | F> {
  return Effect.suspend(() => {
    const expired = new AbortController();
    const since = performance.now();
    const left = () => ms - (performance.now() - since);
    const over = Effect.suspend(() => {
      const failure = expire(ms);
      expired.abort(failure);
      return Effect.fail(failure);
    });
    const inTime = Effect.suspend(() => (left() > 0 ? Effect.void : over));
    // Set once the start yields: what it blocked before that is not waited for again.
    const late = Effect.suspend(() => Effect.sleep(Math.max(Math.ceil(left()), 0))).pipe(
      Effect.andThen(over),
    );
    const work = start({ expired: expired.signal, inTime });
    return Effect.raceFirst(Effect.interruptible(work), late);
  });
}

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
