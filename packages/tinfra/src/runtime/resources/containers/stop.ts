import { Effect, Result } from 'effect';
import { combineFailures, TinfraError } from '../../errors';

/** The longest delay Node and Bun accept; a longer one fires at once. */
export const maxTimerMs = 2_147_483_647;
/** How long a container or a process gets to exit after its stop signal. */
export const defaultStopTimeoutMs = 10_000;
/** How long an engine that is already removing a container gets to finish. */
const removalMs = 10_000;

/** `stopTimeoutMs`, or the default; throws unless it is a whole number of milliseconds from 0. */
export function stopTimeoutOf(stopTimeoutMs: number = defaultStopTimeoutMs): number {
  if (!Number.isInteger(stopTimeoutMs) || stopTimeoutMs < 0 || stopTimeoutMs > maxTimerMs)
    throw new TinfraError(
      'invalid_options',
      `stopTimeoutMs ${stopTimeoutMs} must be a whole number of milliseconds from 0 to ${maxTimerMs}`,
    );
  return stopTimeoutMs;
}

/** The grace for an engine that takes whole seconds: never less than was asked for. */
export function stopSeconds(stopTimeoutMs?: number): number {
  return Math.ceil(stopTimeoutOf(stopTimeoutMs) / 1000);
}

/** What an engine does to stop one container it owns. */
export interface ContainerStop {
  /**
   * Sends the stop signal of the image and waits out the grace, killing what is left; resolves also
   * when the container is stopped or gone. `signal` cancels the wait.
   */
  readonly stop: (signal: AbortSignal) => Promise<unknown>;
  /** Kills and removes the container and its anonymous volumes; resolves once it is gone. */
  readonly remove: () => Promise<unknown>;
}

function attempt<T>(work: () => Promise<T>) {
  return Effect.tryPromise({ try: work, catch: (error) => error });
}

/** Fails with the reason once `signal` aborts, for an engine that cannot cancel its wait itself. */
function aborted(signal: AbortSignal) {
  return Effect.callback<never, unknown>((resume) => {
    const abort = () => resume(Effect.fail(signal.reason));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    return Effect.sync(() => signal.removeEventListener('abort', abort));
  });
}

async function settled<T>(program: Effect.Effect<T, unknown>): Promise<T> {
  const outcome = await Effect.runPromise(Effect.result(program));
  if (Result.isFailure(outcome)) throw outcome.failure;
  return outcome.success;
}

/**
 * The ordinary release of a container: a graceful stop, then removal. An aborted `signal` skips what
 * is left of the grace and removes at once. A stop that fails still removes, and stays a failure.
 */
export function stopAndRemove(container: ContainerStop, signal: AbortSignal): Promise<void> {
  return settled(
    Effect.gen(function* () {
      const failures: unknown[] = [];
      if (!signal.aborted) {
        const wait = attempt(() => container.stop(signal));
        const stopped = yield* Effect.result(Effect.raceFirst(wait, aborted(signal)));
        if (Result.isFailure(stopped) && !signal.aborted) failures.push(stopped.failure);
      }
      const removed = yield* Effect.result(attempt(container.remove));
      if (Result.isFailure(removed)) failures.push(removed.failure);
      if (failures.length) yield* Effect.fail(combineFailures(failures, 'Stopping failed'));
    }),
  );
}

/** Undoes a start that failed; what cannot be undone follows the failure and never replaces it. */
export async function failStart(failure: unknown, undo: () => Promise<unknown>): Promise<never> {
  try {
    await undo();
  } catch (left) {
    throw combineFailures([failure, left]);
  }
  throw failure;
}

/** Waits for a removal that is under way; throws `refused` unless the container goes. */
export function untilGone(remains: () => Promise<boolean>, refused: unknown): Promise<void> {
  const gone = Effect.gen(function* () {
    while (yield* attempt(remains)) yield* Effect.sleep(50);
  });
  return settled(
    gone.pipe(
      Effect.timeoutOrElse({
        duration: removalMs,
        orElse: () =>
          Effect.fail(new Error('Container removal was not confirmed', { cause: refused })),
      }),
    ),
  );
}
