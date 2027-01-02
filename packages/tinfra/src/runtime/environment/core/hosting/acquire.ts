import { select } from '../../../execution/graph';
import { combineFailures, listedFailures, TinfraError } from '../../../errors';
import { openSession, ResourceError, runSession } from '../../../execution';
import { cleanupDeadline, missingBinaries, requireBinaries } from '../../../resources';
import type { Capabilities, Environment, Resource } from '../../../resources';
import type { HostedOptions, Session, SessionOptions } from '../../../execution';
import { Effect, Exit, Fiber, Scope } from 'effect';
import { attempt, run, SessionError } from '../lifetime';
import type { CloseOptions, Deadline, SessionOutputs } from '../../types';
import { closeChecked } from './expect';

export interface Acquired {
  readonly outputs: SessionOutputs;
  /** The views of its local resources; absent when nothing was started here. */
  readonly views?: ReadonlyMap<string, object>;
  readonly kept: () => Promise<readonly string[]>;
  /** Says when a resource that was up dies. */
  readonly live?: LiveSession;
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
  readonly migrationCwd?: HostedOptions['migrationCwd'];
  readonly declarations?: HostedOptions['declarations'];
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

function sessionOptions(options: AcquireOptions): HostedOptions {
  const { capabilities, cleanupTimeoutMs, signal, onProgress, migrationCwd } = options;
  const { declarations } = options;
  return {
    capabilities,
    migrationCwd,
    declarations,
    ...(cleanupTimeoutMs === undefined ? {} : { cleanupTimeoutMs }),
    ...(signal ? { signal } : {}),
    ...(onProgress ? { onProgress } : {}),
  };
}

/** A session that stays open until `close`, which throws what its release failed with. */
function holdSession(wanted: Environment, options: AcquireOptions, closing: () => Deadline) {
  const ready = deferred<{
    session: Session;
    views: ReadonlyMap<string, object>;
    live: LiveSession;
  }>();
  const held = deferred<void>();
  let releaseError: unknown;
  let releaseFailed = false;
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const use = async (session: Session, views: ReadonlyMap<string, object>, live: LiveSession) => {
      ready.resolve({ session, views, live });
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
    const opened = yield* attempt(() => ready.promise).pipe(
      Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(scope, Exit.void) : Effect.void)),
    );
    const close = async () => {
      await Effect.runPromise(Scope.close(scope, Exit.void));
      if (releaseFailed) throw releaseError;
    };
    return { ...opened, close };
  });
}

/** The session that a `use` without `needs` and a stack grow one resource at a time. */
export const growSession = (options: AcquireOptions) => openSession(sessionOptions(options));

/** `error` followed by what could not be released after it. */
export function withCleanup(error: unknown, failures: readonly unknown[]) {
  if (!failures.length) return error;
  if (error instanceof ResourceError && failures.every((item) => item instanceof ResourceError)) {
    error.cleanup.push(...failures);
    return error;
  }
  return combineFailures([error, ...failures]);
}

/** Each resource that `cause` says failed, with its failure: also what could not be released. */
export function failedResources(cause: unknown): readonly (readonly [string, unknown])[] {
  return listedFailures(cause).flatMap((failure) =>
    failure instanceof ResourceError
      ? [failure, ...failure.cleanup].map((each) => [each.id, each] as const)
      : [],
  );
}

/**
 * Whether releasing what a start of `resource` made proves that nothing is left, so it may start
 * again. `failed` is what an attempt rejected with: without it, the resource came up.
 */
export function retryable({ provider, migrate }: Resource, failed?: Error) {
  // A job, or what is not ours, may have written something that releasing it does not undo.
  if (provider.kind === 'job' || provider.ownership !== 'owned') return false;
  // A migration that may have run half way is never replayed on its own.
  if (failed && migrate !== undefined) return false;
  // A failed attempt has something to release, and so to prove, only if its lease arrived.
  return !failed || (failed instanceof ResourceError && failed.phase === 'ready');
}

/**
 * Throws what opening one resource on its own failed with: the Tinfra error that stopped its start,
 * when releasing what the attempt made left nothing else to report, and `error` itself otherwise.
 */
export function standaloneFailure(error: unknown): never {
  if (ResourceError.is(error) && error.phase !== 'release' && error.cleanup.length === 0)
    throw TinfraError.is(error.cause) ? error.cause : error;
  throw error;
}

/** A resource that the abort stopped is the abort itself: only what it did not release is news. */
export function stopped(reason: unknown, error: unknown) {
  // The reason itself is never inspected: it is the caller's value, maybe a `Proxy`.
  if (Object.is(error, reason) || !(error instanceof ResourceError)) return error;
  if (error.phase === 'release' || !Object.is(error.cause, reason)) return error;
  return error.cleanup.length ? combineFailures([reason, ...error.cleanup]) : reason;
}

/**
 * Throws what closing adds to `failure`. A resource that died while the test ran fails the test, and
 * releasing its session says the same death again.
 */
export function throwNews(cleanup: unknown, failure: unknown) {
  const listed = listedFailures(cleanup);
  const repeats = (item: unknown): item is ResourceError =>
    item instanceof ResourceError &&
    failure instanceof ResourceError &&
    item.id === failure.id &&
    item.phase === failure.phase &&
    Object.is(item.cause, failure.cause);
  if (!listed.some(repeats)) throw cleanup;
  const news = listed.flatMap((item) => (repeats(item) ? item.cleanup : [item]));
  if (news.length) throw combineFailures(news);
}

export async function runAcquire(wanted: Environment, options: AcquireOptions): Promise<Acquired> {
  let closing: Deadline | undefined;
  const { cleanupTimeoutMs } = options;
  const program = Effect.map(
    holdSession(wanted, options, () => (closing ??= cleanupDeadline(cleanupTimeoutMs))),
    ({ session, views, live, close }) => {
      let closed: Promise<void> | undefined;
      return {
        outputs: session.outputs,
        views,
        kept: () => session.kept(),
        live,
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

/** What a session says about a resource that dies while it is up. */
type LiveSession = Pick<ReturnType<typeof openSession>, 'signal' | 'death'>;

/** Never succeeds: fails once a resource that was up dies. */
function died(session: LiveSession) {
  return Effect.callback<never, SessionError>((resume) => {
    const die = () => resume(Effect.fail(new SessionError({ cause: session.death() })));
    if (session.signal.aborted) die();
    else session.signal.addEventListener('abort', die, { once: true });
    return Effect.sync(() => session.signal.removeEventListener('abort', die));
  });
}

/** Runs `work`, cut as soon as a resource that was up dies; not started if one already has. */
export function guard<A>(session: LiveSession, work: () => Promise<A>) {
  return run(
    Effect.suspend(() =>
      session.signal.aborted ? died(session) : Effect.raceFirst(died(session), attempt(work)),
    ),
  );
}

/** Calls `tell` once if a resource that was up dies, for as long as it is run. */
export function heeding(session: LiveSession, tell: () => void) {
  return died(session).pipe(Effect.catch(() => Effect.sync(() => tell())));
}

/** `heeding` from outside Effect; returns how to stop listening. */
export function onDeath(session: LiveSession, tell: () => void) {
  const listening = Effect.runFork(heeding(session, tell));
  return () => void Effect.runFork(Fiber.interrupt(listening));
}
