import { Data, Effect } from 'effect';
import { listedFailures, TinfraError } from '../errors';
import { mapRefs, refTarget } from '../resources';
import type {
  AcquireContext,
  Capabilities,
  Environment,
  Fork,
  Lease,
  Resource,
} from '../resources';
import { reapOrphans, reapStateDirectories } from '../resources/containers';
import { ResourceError } from './errors';
import { prepareIsolated } from './isolation';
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
  readonly environment: Environment;
  readonly ids: Map<object, string>;
  readonly outputs: Record<string, Outputs>;
  readonly failures: Promise<never>[];
  readonly cleanup: ResourceFailure[];
  /** Rejections already split into `cleanup`: one start shared by resources rejects each of them. */
  readonly split: Set<unknown>;
  readonly prepared: Fork[];
  /** What has to be released, in acquisition order. */
  readonly held: Map<string, Releases>;
  readonly id: string;
  readonly controller: AbortController;
  readonly cleanupTimeoutMs: number;
  readonly capabilities: Capabilities;
  readonly onProgress?: SessionOptions['onProgress'];
  closing: boolean;
  readonly signal: AbortSignal;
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
): AcquireContext & { readonly cleanupTimeoutMs: number } {
  const { onProgress, signal, capabilities, cleanupTimeoutMs } = state;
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

/**
 * A start that failed. What the provider could not undo is listed as a release that failed, not
 * inside the failure, so it stays with the session even when this failure loses to another one.
 */
function startFailure(id: string, phase: 'acquire' | 'ready', error: unknown, state: State) {
  const [cause, ...left] = listedFailures(error);
  if (!state.split.has(error))
    for (const failure of left)
      state.cleanup.push(new ResourceFailure({ id, phase: 'release', cause: failure }));
  if (left.length > 0) state.split.add(error);
  return new ResourceFailure({ id, phase, cause });
}

/** Calls the provider, and records how to release the lease before anything else can happen. */
function lease(id: string, resource: Resource, state: State) {
  return Effect.uninterruptible(
    Effect.tryPromise({
      try: () =>
        resource.provider.acquire(
          resource.config,
          resolvedInputs(state, resource),
          acquireContext(id, state),
        ),
      catch: (error) => startFailure(id, 'acquire', error, state),
    }).pipe(
      Effect.tap((item) =>
        Effect.sync(() => {
          state.held.set(
            id,
            resource.provider.ownership === 'borrowed'
              ? []
              : [(signal) => item.release({ signal })],
          );
        }),
      ),
    ),
  );
}

function waitReady(id: string, state: State, item: Lease<Outputs>) {
  if (item.failed)
    state.failures.push(
      item.failed.catch((cause: unknown) => {
        const error = new ResourceFailure({ id, phase: 'ready', cause });
        if (!state.closing) state.controller.abort(error);
        throw error;
      }),
    );
  return race([item.ready({ signal: state.signal }), ...state.failures], state.signal).pipe(
    Effect.mapError((cause) =>
      cause instanceof ResourceError || cause instanceof ResourceFailure
        ? cause
        : startFailure(id, 'ready', cause, state),
    ),
  );
}

function acquire(id: string, state: State) {
  const resource = state.environment[id];
  if (!resource) return Effect.fail(new Error(`Unknown resource ${id}`));
  let phase: 'acquire' | 'ready' = 'acquire';
  return Effect.gen(function* () {
    phase = 'acquire';
    const item = yield* lease(id, resource, state);
    phase = 'ready';
    yield* waitReady(id, state, item);
    state.outputs[id] = yield* prepareIsolated(resource, item.outputs, {
      session: state.id,
      signal: state.signal,
      cleanupTimeoutMs: state.cleanupTimeoutMs,
      failure: (error) => startFailure(id, 'ready', error, state),
      release: (step) => state.held.get(id)?.unshift(step),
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

export function acquireLevel(ids: readonly string[], state: State, concurrency: number) {
  return Effect.forEach(ids, (id) => acquire(id, state), { concurrency, discard: true });
}
