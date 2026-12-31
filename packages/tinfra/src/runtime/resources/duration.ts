import { Effect } from 'effect';
import { listedFailures, TinfraError } from '../errors';
import { maxTimerMs } from './containers';

/** The deadline of a whole cleanup, unless the project configures another. */
export const defaultCleanupTimeoutMs = 60_000;

/** Whether `ms` is a whole number of milliseconds, from 1 to what a timer can wait for. */
export function isDuration(ms: number, max = maxTimerMs): boolean {
  return Number.isInteger(ms) && ms >= 1 && ms <= max;
}

/** `value`, if it is a duration up to `max`. */
export function checkTimerMs(value: number, name: string, max = maxTimerMs): number {
  if (!isDuration(value, max))
    throw new RangeError(`${name} must be a whole number of milliseconds from 1 to ${max}`);
  return value;
}

/**
 * Waits for `work`, which may never settle, until `expired` aborts: then it fails with that reason,
 * and `work` is the caller's to clean up with `releaseLate`. Without `expired` it only waits.
 */
export function unlessExpired<T>(work: Promise<T>, expired: AbortSignal | undefined) {
  // Not two raced fibers: a start is uninterruptible, and would wait for the loser.
  return Effect.callback<T, unknown>((resume) => {
    const expire = () => resume(Effect.fail(expired?.reason));
    if (expired?.aborted) expire();
    else expired?.addEventListener('abort', expire, { once: true });
    work.then(
      (value) => resume(Effect.succeed(value)),
      (error: unknown) => resume(Effect.fail(error)),
    );
  });
}

/** The failure of what did not start within its `startupTimeoutMs`. */
export function startupTimeout(what: string, ms: number, stage: string) {
  return new TinfraError('timeout', `${what} timed out after ${ms} ms during ${stage}`);
}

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

/** Releases what a start that was given up yields late, and reports what its failure left behind. */
export async function releaseLate<T>(work: Promise<T>, release: (value: T) => unknown) {
  let value: T;
  try {
    value = await work;
  } catch (error) {
    const left = listedFailures(error).slice(1);
    if (left.length > 0)
      throw new AggregateError(left, 'A start given up left something behind', { cause: error });
    return;
  }
  await release(value);
}

/**
 * The cleanup deadline of the project, read from what the session passes to a provider: a provider
 * of Tinfra needs it to undo a start that failed half way.
 */
export function cleanupTimeoutOf(context: object): number {
  return 'cleanupTimeoutMs' in context && typeof context.cleanupTimeoutMs === 'number'
    ? context.cleanupTimeoutMs
    : defaultCleanupTimeoutMs;
}

/** The single deadline of one cleanup, shared by everything it releases. */
export interface Deadline {
  /** Aborted once the time is over. The first read starts the clock. */
  readonly signal: AbortSignal;
  /**
   * Starts `work`, however little time is left, and waits for it until the deadline; past it, fails
   * naming `what`, also when the work blocked the event loop. While it waits, its timer keeps the
   * process alive, so a release that never ends is reported instead of ignored.
   */
  run(what: string, work: () => unknown): Effect.Effect<void, unknown>;
  /** Runs work that does not count against the deadline while no release is waited on. */
  outside<T>(work: () => Promise<T>): Promise<T>;
}

class CleanupDeadline implements Deadline {
  readonly #controller = new AbortController();
  readonly #timeoutMs: number;
  /** The time the cleanup had used when the clock last started. */
  #used = 0;
  /** When the clock last started; undefined while it stands still. */
  #since: number | undefined;
  #started = false;
  #waiting = 0;
  #outside = 0;

  constructor(timeoutMs: number) {
    this.#timeoutMs = timeoutMs;
  }

  get signal(): AbortSignal {
    this.#advance(() => {
      this.#started = true;
    });
    return this.#controller.signal;
  }

  run(what: string, work: () => unknown): Effect.Effect<void, unknown> {
    return Effect.suspend(() => this.#wait(what, work));
  }

  outside<T>(work: () => Promise<T>): Promise<T> {
    this.#advance(() => {
      this.#outside += 1;
    });
    return work().finally(() =>
      this.#advance(() => {
        this.#outside -= 1;
      }),
    );
  }

  /** Counts the time up to now, applies `change` and returns what is left, aborting at none. */
  #advance(change: () => void = () => {}): number {
    const now = performance.now();
    if (this.#since !== undefined) this.#used += now - this.#since;
    change();
    // The clock stands still only while no release is waited on and something runs outside it.
    const runs = this.#started && (this.#waiting > 0 || this.#outside === 0);
    this.#since = runs ? now : undefined;
    const left = this.#timeoutMs - this.#used;
    if (left <= 0) this.#expire();
    return left;
  }

  #expire(): void {
    if (this.#controller.signal.aborted) return;
    this.#used = Math.max(this.#used, this.#timeoutMs);
    const reason = `Cleanup did not finish within ${this.#timeoutMs} ms`;
    this.#controller.abort(new TinfraError('timeout', reason));
  }

  #wait(what: string, work: () => unknown) {
    const left = this.#advance(() => {
      this.#started = true;
      this.#waiting += 1;
    });
    const { signal } = this.#controller;
    // An async call turns a synchronous throw of `work` into a rejection.
    const running = (async () => work())();
    // The deadline may win before anything listens to it.
    running.catch(() => {});
    const late = () =>
      new TinfraError('timeout', `${what} was not released within ${this.#timeoutMs} ms`, {
        cause: signal.reason,
      });
    const released = Effect.tryPromise({
      try: () => running,
      catch: (error) => (signal.aborted && error === signal.reason ? late() : error),
    }).pipe(
      // Work that blocks the event loop can settle before the timer has had its turn.
      Effect.andThen(
        Effect.suspend(() =>
          left > 0 && this.#advance() <= 0 ? Effect.fail(late()) : Effect.void,
        ),
      ),
    );
    // `work` may have blocked, so the timer takes what is left when it is set, rounded up so that it
    // cannot fire early. With nothing left it still yields once, so settled work is seen.
    const over = Effect.suspend(() => Effect.sleep(Math.max(Math.ceil(this.#advance()), 0))).pipe(
      Effect.andThen(
        Effect.suspend(() => {
          this.#expire();
          return Effect.fail(late());
        }),
      ),
    );
    // Releases run as finalizers, which are uninterruptible: the loser of the race must not be.
    return Effect.raceFirst(Effect.interruptible(released), Effect.interruptible(over)).pipe(
      Effect.ensuring(
        Effect.sync(() =>
          this.#advance(() => {
            this.#waiting -= 1;
          }),
        ),
      ),
    );
  }
}

/** A deadline for one cleanup: its clock starts with the first release. */
export function cleanupDeadline(timeoutMs = defaultCleanupTimeoutMs): Deadline {
  return new CleanupDeadline(timeoutMs);
}
