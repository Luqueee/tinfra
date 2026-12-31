import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Clock, Effect } from 'effect';
import { fail } from '../format/run';

export type LockMode = 'shared' | 'exclusive';

export interface Held {
  release(): void;
}

/** `unavailable`: the lock file cannot be used, as in a read-only store. */
export type Attempt = Held | 'busy' | 'unavailable';

function isBusy(error: unknown) {
  return error instanceof Error && 'errcode' in error && error.errcode === 5;
}

/**
 * One try at the SQLite lock of `path`, which creates the file when it is missing. The operating
 * system frees the lock when the process dies.
 */
export function tryLock(path: string, mode: LockMode): Attempt {
  // Loaded here so that only cache operations need SQLite.
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  let database: InstanceType<typeof DatabaseSync> | undefined;
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    database = new DatabaseSync(path, { timeout: 0 });
    database.exec(
      mode === 'exclusive' ? 'BEGIN EXCLUSIVE' : 'BEGIN; SELECT count(*) FROM sqlite_master',
    );
  } catch (error) {
    database?.close();
    return isBusy(error) ? 'busy' : 'unavailable';
  }
  let open: typeof database | undefined = database;
  return {
    release() {
      open?.close();
      open = undefined;
    },
  };
}

export interface Wait {
  readonly waitMillis: number;
  readonly pollMillis: number;
}

export interface Waiting<R> {
  readonly wait: Wait;
  readonly component?: string;
  /** Called once, when the lock is first found busy. */
  readonly onBusy?: () => void;
  /** Stops waiting, without a lock, when it succeeds with true. */
  readonly skip?: Effect.Effect<boolean, never, R>;
}

const attemptLock = (path: string, mode: LockMode) =>
  Effect.acquireRelease(
    Effect.sync(() => tryLock(path, mode)),
    (held) => Effect.sync(() => (typeof held === 'string' ? undefined : held.release())),
  );

/**
 * Polls until the lock is free, holding it for the scope. Cancellable and bounded. Undefined
 * when `skip` ended the wait.
 */
export function lockFile<R = never>(path: string, mode: LockMode, options: Waiting<R>) {
  return Effect.gen(function* () {
    const { waitMillis, pollMillis } = options.wait;
    const deadline = (yield* Clock.currentTimeMillis) + waitMillis;
    for (let round = 0; ; round++) {
      const held = yield* attemptLock(path, mode);
      if (held !== 'busy') return held;
      if (round === 0) options.onBusy?.();
      if (options.skip && (yield* options.skip)) return undefined;
      if ((yield* Clock.currentTimeMillis) >= deadline)
        return yield* fail(
          'store_busy',
          'The store entry stayed locked',
          options.component === undefined ? {} : { component: options.component },
        );
      yield* Effect.sleep(pollMillis);
    }
  });
}
