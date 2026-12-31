import { Data, Effect } from 'effect';
import { listedFailures, TinfraError } from '../errors';
import { mapRefs, refTarget } from '../resources';
import type { AcquireContext, Capabilities, Fork, Lease, Resource } from '../resources';
import { reapOrphans, reapStateDirectories } from '../resources/containers';
import { ResourceError } from './errors';
import { prepareTarget } from './isolation';
import type { SessionOptions } from './model';
import { race } from './race';
import type { Releases } from './release';

type Outputs = Record<string, string>;

export class ResourceFailure extends Data.TaggedError('ResourceFailure')<{
  readonly id: string;
  readonly phase: 'acquire' | 'ready' | 'release';
  readonly cause: unknown;
}> {}

export interface State {
  /** By name; a session that grows adds each resource as it is asked for. */
  readonly environment: Record<string, Resource>;
  readonly ids: Map<object, string>;
  readonly outputs: Record<string, Outputs>;
  /** The views of local resources, published and removed with their outputs. Never leaves this process. */
  readonly views: Map<string, object>;
  readonly cleanup: ResourceFailure[];
  /** Rejections already split into `cleanup`: one start shared by resources rejects each of them. */
  readonly split: Set<unknown>;
  readonly prepared: Fork[];
  /** What has to be released, in acquisition order; each entry is that of one attempt. */
  readonly held: Map<string, Releases>;
  readonly id: string;
  readonly controller: AbortController;
  readonly cleanupTimeoutMs: number;
  /** Where migration commands run; the working directory when undefined. */
  readonly migrationCwd?: string | undefined;
  readonly capabilities: Capabilities;
  readonly onProgress?: SessionOptions['onProgress'];
  closing: boolean;
  readonly signal: AbortSignal;
}

/** What one start of one resource runs against, and what it leaves to undo. */
export interface Attempt {
  /** Cancels this resource alone; in a batch it is the controller of the session. */
  readonly controller: AbortController;
  /** Where the references to other resources are read from. */
  readonly outputs: Readonly<Record<string, Outputs>>;
  /** How to undo it. Its identity tells this start from a later one of the same resource. */
  readonly releases: Releases;
  /** What could not be undone. */
  readonly cleanup: ResourceFailure[];
  readonly prepared: Fork[];
}

interface Running extends Attempt {
  /** Aborts with the session or with `controller`. */
  readonly signal: AbortSignal;
  /** Rejections already split into `cleanup`; see `State.split`. */
  readonly split: Set<unknown>;
}

/** Containers and directories a dead run left behind; whatever goes wrong never fails the session. */
export function sweepOrphans({ containers }: Capabilities) {
  const directories = Effect.ignore(Effect.tryPromise(() => reapStateDirectories()));
  if (!containers) return directories;
  const orphans = Effect.ignore(
    Effect.tryPromise(() => reapOrphans(containers, { signal: AbortSignal.timeout(10_000) })),
  );
  return Effect.andThen(directories, orphans);
}

/** What a provider receives to acquire the resource `id`; `report` feeds the session's `onProgress`. */
function acquireContext(
  id: string,
  state: State,
  signal: AbortSignal,
): AcquireContext & { readonly cleanupTimeoutMs: number } {
  const { onProgress, capabilities, cleanupTimeoutMs } = state;
  return {
    id,
    session: state.id,
    signal,
    capabilities,
    // For a provider of Tinfra that has to undo a start that failed half way.
    cleanupTimeoutMs,
    report: (message, detail) =>
      onProgress?.({ resource: id, message, ...(detail ? { detail: true } : {}) }),
  };
}

function resolvedInputs(state: State, resource: Resource, { outputs }: Attempt): Outputs {
  const inputs: Outputs = {};
  for (const [key, value] of Object.entries(resource.inputs)) {
    inputs[key] = mapRefs(value, (reference) => {
      const id = refTarget(reference, state.ids, state.environment);
      const output = id === undefined ? undefined : outputs[id]?.[reference.output];
      if (output === undefined) throw new Error('Referenced resource output is missing');
      return output;
    });
  }
  return inputs;
}

/**
 * A start that failed. What the provider could not undo is listed as a release that failed, not
 * inside the failure, so it stays with the session even when this failure loses to another one.
 */
function startFailure(id: string, phase: 'acquire' | 'ready', error: unknown, running: Running) {
  const { split, cleanup } = running;
  const [cause, ...left] = listedFailures(error);
  if (!split.has(error))
    for (const failure of left)
      cleanup.push(new ResourceFailure({ id, phase: 'release', cause: failure }));
  if (left.length > 0) split.add(error);
  return new ResourceFailure({ id, phase, cause });
}

/** Calls the provider, and records how to release the lease before anything else can happen. */
function lease(id: string, resource: Resource, state: State, running: Running) {
  return Effect.uninterruptible(
    Effect.tryPromise({
      try: () =>
        resource.provider.acquire(
          resource.config,
          resolvedInputs(state, resource, running),
          acquireContext(id, state, running.signal),
        ),
      catch: (error) => startFailure(id, 'acquire', error, running),
    }).pipe(
      Effect.tap((item) =>
        Effect.sync(() => {
          if (resource.provider.ownership !== 'borrowed')
            running.releases.push((signal) => item.release({ signal }));
          state.held.set(id, running.releases);
        }),
      ),
    ),
  );
}

/**
 * The death of a lease. Once the resource is published it ends the session, since others may be
 * using it; while it is still starting it is a failure of this attempt only. A lease that was
 * released, or replaced by a later attempt, is no longer anyone's.
 */
function watch(id: string, state: State, item: Lease<Outputs>, { controller, releases }: Running) {
  const failed = item.failed?.catch((cause: unknown) => {
    const error = new ResourceFailure({ id, phase: 'ready', cause });
    if (state.held.get(id) === releases && !state.closing)
      (Object.hasOwn(state.outputs, id) ? state.controller : controller).abort(error);
    throw error;
  });
  // Once ready, nothing awaits it: the abort above is how the session learns of it.
  failed?.catch(() => {});
  return failed;
}

function asReadyFailure(id: string, running: Running, error: unknown) {
  return error instanceof ResourceFailure ? error : startFailure(id, 'ready', error, running);
}

function waitReady(
  id: string,
  item: Lease<Outputs>,
  running: Running,
  failed: Promise<never> | undefined,
) {
  const { signal } = running;
  // A provider may throw instead of rejecting; both are a failure to get ready.
  const ready = Promise.resolve().then(() => item.ready({ signal }));
  return race(failed ? [ready, failed] : [ready], signal).pipe(
    Effect.mapError((cause) =>
      cause instanceof ResourceError ? cause : asReadyFailure(id, running, cause),
    ),
  );
}

/** Keeps the view of a local resource, read once. A promise would call a thenable's `then`. */
function publishView(id: string, item: Lease<Outputs>, views: State['views']) {
  const { view } = item;
  const held = typeof view === 'function' || (typeof view === 'object' && view !== null);
  if (!held || typeof Reflect.get(view, 'then') === 'function')
    throw new Error(`Local resource "${id}" needs a view that is an object and not a thenable`);
  views.set(id, view);
}

/** Takes the resource to ready, and only then publishes its outputs. */
function start(
  id: string,
  state: State,
  running: Running,
  phase: { current: 'acquire' | 'ready' },
) {
  const resource = state.environment[id];
  if (!resource) return Effect.fail(new Error(`Unknown resource ${id}`));
  const { signal } = running;
  const checked = Effect.try({
    try: () => signal.throwIfAborted(),
    catch: (error) => asReadyFailure(id, running, error),
  });
  return Effect.gen(function* () {
    yield* checked;
    const item = yield* lease(id, resource, state, running);
    phase.current = 'ready';
    const failed = watch(id, state, item, running);
    yield* waitReady(id, item, running, failed);
    const outputs = yield* prepareTarget(resource, item.outputs, {
      session: state.id,
      signal,
      cleanupTimeoutMs: state.cleanupTimeoutMs,
      migrationCwd: state.migrationCwd,
      failure: (error) => asReadyFailure(id, running, error),
      release: (step) => running.releases.unshift(step),
      register: (prepared) => running.prepared.push(prepared),
    });
    // Cancelled or dead while it was starting: what arrives late is released, never published.
    yield* checked;
    if (resource.provider.local)
      yield* Effect.try({
        try: () => publishView(id, item, state.views),
        catch: (error) => startFailure(id, 'ready', error, running),
      });
    state.outputs[id] = outputs;
  });
}

export function acquire(id: string, state: State, attempt: Attempt) {
  const { controller } = attempt;
  const signal =
    controller === state.controller
      ? state.signal
      : AbortSignal.any([state.signal, controller.signal]);
  const phase: { current: 'acquire' | 'ready' } = { current: 'acquire' };
  const timeoutMs = state.environment[id]?.timeoutMs;
  return start(id, state, { ...attempt, signal, split: state.split }, phase).pipe(
    (effect) =>
      timeoutMs === undefined
        ? effect
        : Effect.raceFirst(
            Effect.interruptible(effect),
            Effect.sleep(timeoutMs).pipe(
              Effect.flatMap(() => {
                const cause = new TinfraError(
                  'timeout',
                  `Resource ${id} timed out after ${timeoutMs} ms`,
                );
                const failure = new ResourceFailure({ id, phase: phase.current, cause });
                controller.abort(failure);
                return Effect.fail(failure);
              }),
            ),
          ),
    Effect.tapError((error) => Effect.sync(() => controller.abort(error))),
  );
}

export function acquireLevel(ids: readonly string[], state: State, concurrency: number) {
  const { controller, outputs, cleanup, prepared } = state;
  return Effect.forEach(
    ids,
    (id) => acquire(id, state, { controller, outputs, cleanup, prepared, releases: [] }),
    { concurrency, discard: true },
  );
}
