import { select } from '../../../execution/graph';
import { combineFailures } from '../../../errors';
import { ResourceError, runSession } from '../../../execution';
import { cleanupDeadline, missingBinaries, requireBinaries } from '../../../resources';
import type { Capabilities, Environment } from '../../../resources';
import type { Session, SessionOptions } from '../../../execution';
import { Effect, Exit, Scope } from 'effect';
import { attempt, run } from '../lifetime';
import type { CloseOptions, Deadline, SessionOutputs } from '../../types';
import { closeChecked } from './expect';

export interface Acquired {
  readonly outputs: SessionOutputs;
  readonly kept: () => Promise<readonly string[]>;
  /**
   * Checks `expect` (unless `failed`), releases everything, then throws what failed. `deadline` is
   * that of a cleanup already under way, which this release is part of.
   */
  release(options?: CloseOptions, deadline?: Deadline): Promise<void>;
}

export function deferred<T>() {
  const settle = { resolve: (_value: T) => {}, reject: (_error: unknown) => {} };
  const promise = new Promise<T>((resolve, reject) => {
    settle.resolve = resolve;
    settle.reject = reject;
  });
  return {
    promise,
    resolve: (value: T) => settle.resolve(value),
    reject: (error: unknown) => settle.reject(error),
  };
}

/** What acquiring needs besides the resources. */
export interface AcquireOptions {
  readonly capabilities: Capabilities;
  /** The deadline of the whole cleanup; default 60 000. */
  readonly cleanupTimeoutMs?: number | undefined;
  readonly signal?: AbortSignal;
  readonly onProgress?: SessionOptions['onProgress'];
}

/** Holds a session open until `release`, so a scope can outlive a callback. */
export async function acquire(
  environment: Environment,
  roots: readonly string[],
  options: AcquireOptions,
): Promise<Acquired> {
  const wanted = select(environment, roots);
  if (Object.keys(wanted).length === 0)
    return { outputs: {}, kept: async () => [], release: async () => {} };
  requireBinaries(missingBinaries(wanted));
  return runAcquire(wanted, options);
}

/** The declared executables missing for what starting `roots` of `environment` would start. */
export function missingIn(environment: Environment, roots: readonly string[]) {
  return missingBinaries(select(environment, roots));
}

function sessionOptions(options: AcquireOptions): SessionOptions {
  const { capabilities, cleanupTimeoutMs, signal, onProgress } = options;
  return {
    capabilities,
    ...(cleanupTimeoutMs === undefined ? {} : { cleanupTimeoutMs }),
    ...(signal ? { signal } : {}),
    ...(onProgress ? { onProgress } : {}),
  };
}

/** A session that stays open until `close`, which throws what its release failed with. */
function holdSession(wanted: Environment, options: AcquireOptions, closing: () => Deadline) {
  const ready = deferred<Session>();
  const held = deferred<void>();
  let releaseError: unknown;
  let releaseFailed = false;
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const use = async (session: Session) => {
      ready.resolve(session);
      await held.promise;
    };
    const finished = runSession(wanted, use, sessionOptions(options), closing);
    finished.catch(ready.reject);
    yield* Scope.addFinalizer(
      scope,
      attempt(async () => {
        held.resolve(undefined);
        await finished;
      }).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            releaseFailed = true;
            releaseError = error.cause;
          }),
        ),
      ),
    );
    const session = yield* attempt(() => ready.promise).pipe(
      Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(scope, Exit.void) : Effect.void)),
    );
    const close = async () => {
      await Effect.runPromise(Scope.close(scope, Exit.void));
      if (releaseFailed) throw releaseError;
    };
    return { session, close };
  });
}

/** A resource that the abort stopped is the abort itself: only what it did not release is news. */
function stopped(reason: unknown, error: unknown) {
  // The reason itself is never inspected: it is the caller's value, maybe a `Proxy`.
  if (Object.is(error, reason) || !(error instanceof ResourceError)) return error;
  if (error.phase === 'release' || !Object.is(error.cause, reason)) return error;
  return error.cleanup.length ? combineFailures([reason, ...error.cleanup]) : reason;
}

export async function runAcquire(wanted: Environment, options: AcquireOptions): Promise<Acquired> {
  let closing: Deadline | undefined;
  const { cleanupTimeoutMs } = options;
  const program = Effect.map(
    holdSession(wanted, options, () => (closing ??= cleanupDeadline(cleanupTimeoutMs))),
    ({ session, close }) => {
      let closed: Promise<void> | undefined;
      return {
        outputs: session.outputs,
        kept: () => session.kept(),
        release(how?: CloseOptions, deadline?: Deadline) {
          closing ??= deadline ?? cleanupDeadline(cleanupTimeoutMs);
          const checked = { failed: how?.failed === true, deadline: closing };
          return (closed ??= closeChecked(wanted, session.outputs, checked, close));
        },
      };
    },
  );
  // Not interrupted: the session watches the signal, and its rejection lists what was not released.
  return run(program).catch((error: unknown) => {
    const { signal } = options;
    throw signal?.aborted ? stopped(signal.reason, error) : error;
  });
}
