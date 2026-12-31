import { randomUUID } from 'node:crypto';
import { Data, Effect, Result } from 'effect';
import { plan } from './graph';
import { TinfraError } from '../errors';
import { mapRefs, refTarget } from '../resources';
import type { Capabilities, Environment, Fork, Lease, Resource } from '../resources';
import { acquireContext } from './context';
import { ResourceError } from './errors';
import { keptBy, prepareIsolated } from './isolation';
import type { Session, SessionOptions } from './model';
import { race } from './race';
import { sweepOrphans } from './sweep';

type Outputs = Record<string, string>;

class ResourceFailure extends Data.TaggedError('ResourceFailure')<{
  readonly id: string;
  readonly phase: 'acquire' | 'ready' | 'release';
  readonly cause: unknown;
}> {}

function resolvedInputs(state: State, resource: Resource): Outputs {
  const inputs: Outputs = {};
  for (const [key, value] of Object.entries(resource.inputs)) {
    inputs[key] = mapRefs(value, (reference) => {
      const id = refTarget(reference, state.ids, state.environment);
      const output = id === undefined ? undefined : state.outputs[id]?.[reference.output];
      if (output === undefined) throw new Error('Referenced resource output is missing');
      return output;
    });
  }
  return inputs;
}

interface State {
  readonly environment: Environment;
  readonly ids: Map<object, string>;
  readonly outputs: Record<string, Outputs>;
  readonly failures: Promise<never>[];
  readonly cleanup: ResourceFailure[];
  readonly prepared: Fork[];
  cleanupSignal?: AbortSignal;
  readonly id: string;
  readonly controller: AbortController;
  readonly cleanupTimeoutMs: number;
  readonly capabilities: Capabilities;
  readonly onProgress?: SessionOptions['onProgress'];
  closing: boolean;
  readonly signal: AbortSignal;
}

function releaseLease(id: string, resource: Resource, lease: Lease<Outputs>, state: State) {
  if (resource.provider.ownership === 'borrowed') return Effect.void;
  return Effect.tryPromise({
    try: () =>
      lease.release({ signal: state.cleanupSignal ?? AbortSignal.timeout(state.cleanupTimeoutMs) }),
    catch: (cause) => new ResourceFailure({ id, phase: 'release', cause }),
  }).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        state.cleanup.push(error);
      }),
    ),
  );
}

function waitReady(id: string, state: State, lease: Lease<Outputs>) {
  if (lease.failed)
    state.failures.push(
      lease.failed.catch((cause: unknown) => {
        const error = new ResourceFailure({ id, phase: 'ready', cause });
        if (!state.closing) state.controller.abort(error);
        throw error;
      }),
    );
  return race([lease.ready({ signal: state.signal }), ...state.failures], state.signal).pipe(
    Effect.mapError((cause) =>
      cause instanceof ResourceError || cause instanceof ResourceFailure
        ? cause
        : new ResourceFailure({ id, phase: 'ready', cause }),
    ),
  );
}

function acquire(id: string, state: State) {
  const resource = state.environment[id];
  if (!resource) return Effect.fail(new Error(`Unknown resource ${id}`));
  let phase: 'acquire' | 'ready' = 'acquire';
  return Effect.gen(function* () {
    phase = 'acquire';
    const lease = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () =>
          resource.provider.acquire(
            resource.config,
            resolvedInputs(state, resource),
            acquireContext(id, state),
          ),
        catch: (cause) => new ResourceFailure({ id, phase: 'acquire', cause }),
      }),
      (item) => releaseLease(id, resource, item, state),
    );
    phase = 'ready';
    yield* waitReady(id, state, lease);
    state.outputs[id] = yield* prepareIsolated(resource, lease.outputs, {
      session: state.id,
      signal: state.signal,
      releaseSignal: () => state.cleanupSignal ?? AbortSignal.timeout(state.cleanupTimeoutMs),
      failure: (step, cause) => new ResourceFailure({ id, phase: step, cause }),
      collect: (error) => state.cleanup.push(error),
      register: (prepared) => state.prepared.push(prepared),
    });
  }).pipe(
    (effect) =>
      resource.timeoutMs === undefined
        ? effect
        : Effect.raceFirst(
            Effect.interruptible(effect),
            Effect.sleep(resource.timeoutMs).pipe(
              Effect.flatMap(() => {
                const cause = new TinfraError(
                  'timeout',
                  `Resource ${id} timed out after ${resource.timeoutMs} ms`,
                );
                const failure = new ResourceFailure({ id, phase, cause });
                state.controller.abort(failure);
                return Effect.fail(failure);
              }),
            ),
          ),
    Effect.tapError((error) => Effect.sync(() => state.controller.abort(error))),
  );
}

function acquireLevel(ids: readonly string[], state: State, concurrency: number) {
  return Effect.forEach(ids, (id) => acquire(id, state), { concurrency, discard: true });
}

async function run<T>(
  state: State,
  use: (session: Session) => Promise<T>,
  levels: readonly (readonly string[])[],
  concurrency: number,
): Promise<T> {
  const body = Effect.gen(function* () {
    yield* Effect.try({ try: () => state.signal.throwIfAborted(), catch: (error) => error });
    yield* sweepOrphans(state.capabilities);
    for (const level of levels) yield* acquireLevel(level, state, concurrency);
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
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        state.closing = true;
        state.cleanupSignal = AbortSignal.timeout(state.cleanupTimeoutMs);
      }),
    ),
  );
  let completed: { outcome: Result.Result<T, unknown> } | undefined;
  const program = Effect.uninterruptible(
    Effect.gen(function* () {
      const outcome = yield* Effect.scoped(Effect.result(body));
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
      throw new AggregateError([failure, ...cleanup], 'Session failed and cleanup failed');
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

/**
 * Starts an environment, runs `use` while it is ready, and releases everything afterwards.
 *
 * Resources start in dependency order, in parallel inside a level. Whatever happens to `use`
 * (it returns, throws, a resource dies, the signal aborts) resources are released in reverse
 * order, within the `cleanupTimeoutMs` deadline.
 *
 * @param environment - Resources by name.
 * @param use - Work to run against the ready environment.
 * @param options - Cancellation, concurrency, capabilities and the release deadline.
 * @returns What `use` returned.
 * @throws `ResourceError` when a resource fails to start, become ready or release, or dies
 * while `use` runs. Its `cause` is the provider's error, verbatim: providers must not put secrets in it.
 * @throws `CycleError` when the environment has a dependency loop.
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
  const levels = plan(environment);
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
    prepared: [],
    failures: [],
    id: randomUUID(),
    signal,
    controller,
    cleanupTimeoutMs: options.cleanupTimeoutMs ?? 30_000,
    capabilities: options.capabilities ?? {},
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    closing: false,
  };
  return run(state, use, levels, concurrency);
}
