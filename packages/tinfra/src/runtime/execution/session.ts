import { randomUUID } from 'node:crypto';
import { Effect, Result, Semaphore } from 'effect';
import { checkMigrations, planGraph } from './graph';
import type { Graph } from './graph';
import { combineFailures } from '../errors';
import type { TinfraError } from '../errors';
import { checkTimerMs, cleanupDeadline, defaultCleanupTimeoutMs } from '../resources';
import type { Deadline, Environment, Resource } from '../resources';
import { acquire, acquireLevel, sweepOrphans } from './acquire';
import type { Attempt, State } from './acquire';
import { ResourceError, ResourceFailure } from './errors';
import { keptBy } from './isolation';
import type { Session, SessionOptions } from './model';
import { race } from './race';
import { releaseAll, releaseSteps } from './release';

interface Plan extends Graph {
  readonly concurrency: number;
  /** Called once, when the cleanup starts. */
  readonly closing: () => Deadline;
}

function release(state: State, { dependencies, concurrency, closing }: Plan) {
  return Effect.suspend(() => {
    state.closing = true;
    state.views.clear();
    return releaseAll(state.held, dependencies, {
      concurrency,
      deadline: closing(),
      failed: (id, cause) =>
        void state.cleanup.push(new ResourceFailure({ id, phase: 'release', cause })),
    });
  });
}

/** What runs while a session is ready; the views of its local resources stay inside Tinfra. */
type Use<T> = (
  session: Session,
  views: State['views'],
  live: { readonly signal: AbortSignal; death(): ResourceError | undefined },
) => Promise<T>;

/** `SessionOptions`, plus what only Tinfra's own hosts set. */
export type HostedOptions = SessionOptions & {
  readonly migrationCwd?: string | undefined;
  /** See `State.declarations`; by default what the session starts. */
  readonly declarations?: Environment | undefined;
};

async function run<T>(state: State, use: Use<T>, plan: Plan): Promise<T> {
  const body = Effect.gen(function* () {
    yield* Effect.try({ try: () => state.signal.throwIfAborted(), catch: (error) => error });
    yield* sweepOrphans(state.capabilities);
    for (const level of plan.levels) yield* acquireLevel(level, state, plan.concurrency);
    yield* Effect.try({ try: () => state.signal.throwIfAborted(), catch: (error) => error });
    // A resource that dies aborts the signal, with its failure as the reason.
    const session = { id: state.id, outputs: state.outputs, kept: () => keptBy(state.prepared) };
    const live = { signal: state.signal, death: () => deathOf(state.signal.reason) };
    const using = Promise.resolve().then(() => use(session, state.views, live));
    return yield* race([using], state.signal);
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

const resourceError = ({ id, phase, cause }: ResourceFailure) =>
  new ResourceError(id, phase, cause);

/** The error of a resource death, if that is why a session was aborted. */
const deathOf = (reason: unknown) =>
  reason instanceof ResourceFailure ? resourceError(reason) : undefined;

function sessionResult<T>(outcome: Result.Result<T, unknown>, failures: ResourceFailure[]): T {
  const cleanup = failures.map(resourceError);
  if (Result.isFailure(outcome)) {
    const failure =
      outcome.failure instanceof ResourceFailure ? resourceError(outcome.failure) : outcome.failure;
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

function createState(environment: Environment, options: HostedOptions) {
  const concurrency = options.concurrency ?? 4;
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new RangeError('Concurrency must be a positive integer');
  const cleanupTimeoutMs = options.cleanupTimeoutMs ?? defaultCleanupTimeoutMs;
  checkTimerMs(cleanupTimeoutMs, 'cleanupTimeoutMs');
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, ...(options.signal ? [options.signal] : [])]);
  const known = { ...environment };
  const state: State = {
    environment: known,
    declarations: options.declarations ? { ...options.declarations } : known,
    ids: new Map<object, string>(
      Object.entries(environment).map(([id, resource]) => [resource, id]),
    ),
    outputs: {},
    views: new Map(),
    cleanup: [],
    split: new Set(),
    prepared: [],
    held: new Map(),
    id: randomUUID(),
    signal,
    controller,
    cleanupTimeoutMs,
    migrationCwd: options.migrationCwd,
    capabilities: options.capabilities ?? {},
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    closing: false,
  };
  return { state, concurrency };
}

/** `withSession` for a caller that decides the deadline of the cleanup when the cleanup starts. */
export async function runSession<T>(
  environment: Environment,
  use: Use<T>,
  options: HostedOptions,
  closing: () => Deadline,
): Promise<T> {
  const graph = planGraph(environment);
  checkMigrations(environment, graph.dependencies);
  const { state, concurrency } = createState(environment, options);
  return run(state, use, { ...graph, concurrency, closing });
}

/** Releases one resource of a session that stays open, and returns what could not be undone. */
function releaseOne(state: State, id: string, attempt: Attempt, deadline: Deadline) {
  return Effect.suspend(() => {
    const { releases, cleanup } = attempt;
    // From here on the death of this lease is no news.
    state.held.delete(id);
    Reflect.deleteProperty(state.outputs, id);
    state.views.delete(id);
    const failed = (name: string, cause: unknown) =>
      void cleanup.push(new ResourceFailure({ id: name, phase: 'release', cause }));
    // `cleanup` also has what the provider could not undo while the resource was starting.
    return Effect.map(releaseSteps(id, releases, { deadline, failed }), () =>
      cleanup.map(resourceError),
    );
  });
}

type From = Pick<Attempt, 'controller' | 'outputs'> & { readonly declarations: Environment };

/**
 * One session that grows a resource at a time, which is what acquiring on demand is built on. The
 * caller asks for a resource once, after the ones it depends on, and releases dependents first.
 * Resources refer to each other by name, so `State.ids` stays empty.
 */
export function openSession(options: SessionOptions) {
  const { state, concurrency } = createState({}, { ...options, declarations: {} });
  const slots = Semaphore.makeUnsafe(concurrency);
  const sweep = Effect.runSync(Effect.cached(sweepOrphans(state.capabilities)));
  /** The attempt behind each resource that is not released yet. */
  const attempts = new Map<string, Attempt>();
  let lost: TinfraError | undefined;
  return {
    concurrency,
    /** Aborts only when the session is lost: a resource that was ready died. */
    signal: state.signal,
    outputs: state.outputs,
    views: state.views,
    /** Ends the session with a death that another process saw. */
    lose: (error: TinfraError) => {
      lost ??= error;
      state.controller.abort(error);
    },
    kept: () => keptBy(state.prepared),
    /** The death that ended the session, if one did. */
    death: () => (lost ??= deathOf(state.signal.reason)),
    acquire: (id: string, resource: Resource, from: From) =>
      Effect.suspend(() => {
        state.environment[id] = resource;
        Object.assign(state.declarations, from.declarations);
        const { prepared } = state;
        const { controller, outputs } = from;
        const attempt: Attempt = { controller, outputs, releases: [], cleanup: [], prepared };
        attempts.set(id, attempt);
        return Effect.andThen(sweep, slots.withPermit(acquire(id, state, attempt)));
      }).pipe(
        Effect.mapError((error) =>
          error instanceof ResourceFailure ? resourceError(error) : error,
        ),
      ),
    release: (id: string, deadline: Deadline) =>
      Effect.suspend(() => {
        const attempt = attempts.get(id);
        attempts.delete(id);
        return attempt ? releaseOne(state, id, attempt, deadline) : Effect.succeed([]);
      }),
    /** From here on a resource that dies is one being released. */
    close: () => void (state.closing = true),
  };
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
  const closing = () => cleanupDeadline(timeoutMs);
  // Wrapped so the public callback receives the session and nothing else.
  return runSession(environment, (session) => use(session), options, closing);
}
