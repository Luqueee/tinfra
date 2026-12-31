import { acquire, missingIn, scopedPlan } from '../hosting';
import { closure, environment } from '../state';
import type { State } from '../state';
import type { CloseOptions, Host, StartOptions } from '../../types';
import { checkValueScopes } from './scoped-resources';

function hostPlan(state: State, names: readonly string[] | undefined) {
  const { entries } = state;
  const needed = names === undefined ? undefined : closure(state, names);
  const roots =
    needed?.resources ??
    [...entries].filter(([, entry]) => entry.kind === 'resource').map(([name]) => name);
  const plan = scopedPlan(environment(state), roots);
  if (needed) checkValueScopes(state, plan, needed.values);
  return plan;
}

/** The declared executables missing for `names`, without acquiring anything; see `Tinfra.missingBinaries`. */
export function missingFor(state: State, names: readonly string[] | undefined) {
  const plan = hostPlan(state, names);
  return missingIn(plan.resources, plan.shared);
}

/** What introspection, unlike a host of a test run, decides about its migrations. */
type HostOptions = Pick<StartOptions, 'signal' | 'onProgress'> & {
  readonly migrationCwd?: string | undefined;
};

async function acquireHost(
  state: State,
  plan: ReturnType<typeof hostPlan>,
  options: HostOptions,
): Promise<Host> {
  const acquired = await acquire(plan.resources, plan.shared, {
    capabilities: state.capabilities,
    cleanupTimeoutMs: state.cleanupTimeoutMs,
    migrationCwd: options.migrationCwd,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  });
  let closed: Promise<void> | undefined;
  const close = (closing?: CloseOptions) => (closed ??= acquired.release(closing));
  // Empty records authorize the worker to start these bindings in a shorter scope.
  const outputs =
    plan.deferred.size === 0
      ? acquired.outputs
      : {
          ...acquired.outputs,
          ...Object.fromEntries([...plan.deferred.keys()].map((name) => [name, {}])),
        };
  return { outputs, kept: acquired.kept, close, [Symbol.asyncDispose]: close };
}

/** Plans a host once: what is checked on `resources` is exactly what `acquire` starts. */
export function planHost(state: State, names: readonly string[] | undefined) {
  const plan = hostPlan(state, names);
  return {
    resources: plan.resources,
    acquire: (options: HostOptions) => acquireHost(state, plan, options),
  };
}

/** Acquires the resources of `names` (all of them by default) in this process; see `Tinfra.host`. */
export async function hostState(
  state: State,
  names: readonly string[] | undefined,
  options: HostOptions,
): Promise<Host> {
  return planHost(state, names).acquire(options);
}
