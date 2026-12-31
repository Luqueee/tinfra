import { randomUUID } from 'node:crypto';
import { Effect, Result } from 'effect';
import { planGraph } from './graph';
import type { Graph } from './graph';
import { combineFailures } from '../errors';
import { checkTimerMs, cleanupDeadline, defaultCleanupTimeoutMs } from '../resources';
import type { Deadline, Environment } from '../resources';
import { acquireLevel, ResourceFailure, sweepOrphans } from './acquire';
import type { State } from './acquire';
import { ResourceError } from './errors';
import { keptBy } from './isolation';
import type { Session, SessionOptions } from './model';
import { race } from './race';
import { releaseAll } from './release';

interface Plan extends Graph {
  readonly concurrency: number;
  /** Called once, when the cleanup starts. */
  readonly closing: () => Deadline;
}

function release(state: State, { dependencies, concurrency, closing }: Plan) {
  return Effect.suspend(() => {
    state.closing = true;
    return releaseAll(state.held, dependencies, {
      concurrency,
      deadline: closing(),
      failed: (id, cause) =>
        void state.cleanup.push(new ResourceFailure({ id, phase: 'release', cause })),
    });
  });
}

async function run<T>(state: State, use: (session: Session) => Promise<T>, plan: Plan): Promise<T> {
  const body = Effect.gen(function* () {
    yield* Effect.try({ try: () => state.signal.throwIfAborted(), catch: (error) => error });
    yield* sweepOrphans(state.capabilities);
    for (const level of plan.levels) yield* acquireLevel(level, state, plan.concurrency);
    yield* Effect.try({ try: () => state.signal.throwIfAborted(), catch: (error) => error });
    return yield* race(
      [
        Promise.resolve().then(() =>
          use({ id: state.id, outputs: state.outputs, kept: () => keptBy(state.prepared) }),
        ),
        ...state.failures,
      ],
      state.signal,
    );
  });
  let completed: { outcome: Result.Result<T, unknown> } | undefined;
  const program = Effect.uninterruptible(
    Effect.gen(function* () {
      const outcome = yield* Effect.result(body.pipe(Effect.ensuring(release(state, plan))));
      state.controller.abort();
      completed = { outcome };
    }),
  );
  await Effect.runPromise(program, { signal: state.signal }).catch((error: unknown) => {
    if (!completed) {
      if (state.signal.aborted) throw state.signal.reason;
      throw error;
    }
  });
  if (!completed) throw new Error('Session did not produce a result');
  return sessionResult(completed.outcome, state.cleanup);
}

function sessionResult<T>(outcome: Result.Result<T, unknown>, failures: ResourceFailure[]): T {
  const cleanup = failures.map(({ id, phase, cause }) => new ResourceError(id, phase, cause));
  if (Result.isFailure(outcome)) {
    const failure =
      outcome.failure instanceof ResourceFailure
        ? new ResourceError(outcome.failure.id, outcome.failure.phase, outcome.failure.cause)
        : outcome.failure;
    if (failure instanceof ResourceError) {
      failure.cleanup.push(...cleanup);
      throw failure;
    }
    if (cleanup.length)
      throw combineFailures([failure, ...cleanup], 'Session failed and cleanup failed');
    throw failure;
  }
  if (cleanup.length) {
    const first = cleanup.shift();
    if (first) {
      first.cleanup.push(...cleanup);
      throw first;
    }
  }
  return outcome.success;
}

/** `withSession` for a caller that decides the deadline of the cleanup when the cleanup starts. */
export async function runSession<T>(
  environment: Environment,
  use: (session: Session) => Promise<T>,
  options: SessionOptions,
  closing: () => Deadline,
): Promise<T> {
  const graph = planGraph(environment);
  const concurrency = options.concurrency ?? 4;
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new RangeError('Concurrency must be a positive integer');
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, ...(options.signal ? [options.signal] : [])]);
  const state: State = {
    environment,
    ids: new Map<object, string>(
      Object.entries(environment).map(([id, resource]) => [resource, id]),
    ),
    outputs: {},
    cleanup: [],
    split: new Set(),
    prepared: [],
    held: new Map(),
    failures: [],
    id: randomUUID(),
    signal,
    controller,
    cleanupTimeoutMs: options.cleanupTimeoutMs ?? defaultCleanupTimeoutMs,
    capabilities: options.capabilities ?? {},
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    closing: false,
  };
  return run(state, use, { ...graph, concurrency, closing });
}

/**
 * Starts an environment, runs `use` while it is ready, and releases everything afterwards.
 *
 * Resources start in dependency order, in parallel inside a level. Whatever happens to `use`
 * (it returns, throws, a resource dies, the signal aborts) a resource is released after everything
 * that depends on it, independent ones in parallel, and all of it within one `cleanupTimeoutMs`.
 *
 * @param environment - Resources by name.
 * @param use - Work to run against the ready environment.
 * @param options - Cancellation, concurrency, capabilities and the release deadline.
 * @returns What `use` returned.
 * @throws `ResourceError` when a resource fails to start, become ready or release (also when its
 * release has not ended at the deadline), or dies while `use` runs. Its `cause` is the provider's
 * error, verbatim: providers must not put secrets in it.
 * @throws `CycleError` when the environment has a dependency loop.
 * @throws `RangeError` when `concurrency` or `cleanupTimeoutMs` is not a positive integer in range.
 * @example
 * ```ts
 * const url = await withSession({ db: postgres() }, async (s) => s.outputs.db?.url, {
 *   capabilities: { containers: docker() },
 * });
 * ```
 */
export async function withSession<T>(
  environment: Environment,
  use: (session: Session) => Promise<T>,
  options: SessionOptions = {},
): Promise<T> {
  const timeoutMs = options.cleanupTimeoutMs ?? defaultCleanupTimeoutMs;
  checkTimerMs(timeoutMs, 'cleanupTimeoutMs');
  return runSession(environment, use, options, () => cleanupDeadline(timeoutMs));
}
