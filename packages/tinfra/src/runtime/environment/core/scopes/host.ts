import { randomUUID } from 'node:crypto';
import { TinfraError } from '../../../errors';
import { serveRun, tellHost } from '../../../execution/runners/exchange';
import type { Reports, Told } from '../../../execution/runners/exchange';
import { acquire, missingIn, scopedPlan } from '../hosting';
import { closure, environment } from '../state';
import type { State } from '../state';
import type { CloseOptions, Host, SessionOutputs, StartOptions } from '../../types';
import { onDemand } from './on-demand';
import { closeFailed } from './open';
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
type AcquireHostOptions = Pick<StartOptions, 'signal' | 'onProgress'> & {
  readonly migrationCwd?: string | undefined;
};

/** What `runtime.host` takes besides the names that it serves. */
export type HostOptions = Pick<StartOptions, 'signal' | 'onProgress'> & {
  readonly preload?: readonly string[] | undefined;
};

async function acquireHost(
  state: State,
  plan: ReturnType<typeof hostPlan>,
  options: AcquireHostOptions,
) {
  const acquired = await acquire(plan.resources, plan.shared, {
    capabilities: state.capabilities,
    cleanupTimeoutMs: state.cleanupTimeoutMs,
    migrationCwd: options.migrationCwd,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  });
  let closed: Promise<void> | undefined;
  const close = (closing?: CloseOptions) => (closed ??= acquired.release(closing));
  return { outputs: acquired.outputs, close };
}

/** Plans a host once: what is checked on `resources` is exactly what `acquire` starts. */
export function planHost(state: State, names: readonly string[] | undefined) {
  const plan = hostPlan(state, names);
  return {
    resources: plan.resources,
    acquire: (options: AcquireHostOptions) => acquireHost(state, plan, options),
  };
}

/**
 * The host of a managed run: what the run shares starts as workers ask for it, once, in one session.
 * Nothing outside what `only` needs is served. No client, value or shorter scope is made here.
 */
export function growingHost(
  state: State,
  only: readonly string[] | undefined,
  { onProgress }: { readonly onProgress?: StartOptions['onProgress'] | undefined } = {},
) {
  // Also with no `only`: what cannot be hosted at all is refused before anything starts.
  const served = Object.keys(hostPlan(state, only).resources);
  const permitted = only && new Set(served);
  const owner = onDemand(state, { shares: true, hosts: true, retries: false, onProgress });
  // A resource that dies fails the run: the rest is released at once, and `close` gets that result.
  owner.onDeath(() => void owner.close({ failed: true }).catch(() => {}));
  /** The plan of `names`, if the host serves all of it. */
  const planned = (names: readonly string[]) => {
    const plan = hostPlan(state, names);
    const refused = permitted ? Object.keys(plan.resources).filter((id) => !permitted.has(id)) : [];
    if (refused.length)
      throw new TinfraError(
        'missing_resource',
        `The host does not serve: ${refused.join(', ')}; add them to its names`,
      );
    return plan;
  };
  return {
    /** The outputs of the shared resources `names` need; an empty record starts in the worker. */
    async acquire(names: readonly string[]) {
      const plan = planned(names);
      await owner.get(plan.shared);
      return Object.fromEntries(
        Object.keys(plan.resources).map((id) => [
          id,
          plan.deferred.has(id) ? {} : (owner.outputs[id] ?? {}),
        ]),
      );
    },
    /** Starts the shared resources of `names` ahead of any worker; one not served is refused. */
    async preload(names: readonly string[]) {
      await owner.preload(planned(names).shared);
    },
    onDeath: (tell: (cause: Error | undefined) => void) => owner.onDeath(() => tell(owner.death())),
    /** What was started so far. */
    outputs: (): SessionOutputs => ({ ...owner.outputs }),
    kept: owner.kept,
    /** Fails what is still starting; what is up stays until `close`. */
    cancel: owner.cancel,
    /** Cancels what is still starting, checks `expect` and releases everything. */
    close: (options: CloseOptions = {}) => owner.close(options),
  };
}

// Registered symbol: a config file may load its own copy of tinfra, and its hosts must still answer.
const started = Symbol.for('tinfra.startedOutputs');

const isReader = (value: unknown): value is () => SessionOutputs => typeof value === 'function';

const cancelling = Symbol.for('tinfra.cancelStarting');

const isCancel = (value: unknown): value is (reason: unknown) => void =>
  typeof value === 'function';

/** Fails what `host` is still starting, without releasing what its workers may be using. */
export function cancelStarting(host: Host, reason: unknown): void {
  const cancel: unknown = Reflect.get(host, cancelling);
  if (!isCancel(cancel)) throw new TypeError('Not a Tinfra host');
  cancel(reason);
}

/** The outputs of what `host` has started, for `tinfra test` to keep the logs of. */
export function startedOutputs(host: Host): SessionOutputs {
  const read: unknown = Reflect.get(host, started);
  if (!isReader(read)) throw new TypeError('Not a Tinfra host');
  return read();
}

const reported = Symbol.for('tinfra.reported');

const isReports = (value: unknown): value is () => Reports => typeof value === 'function';

/** What the workers of `host` told about their test files. */
export function reportedBy(host: Host): Reports {
  const read: unknown = Reflect.get(host, reported);
  if (!isReports(read)) throw new TypeError('Not a Tinfra host');
  return read();
}

/** What one test file tells the host of its run; nothing when it runs on its own. */
export function fileReporter(connection: () => string | undefined) {
  const owner = randomUUID();
  const tell = async (event: Told) => {
    const host = connection();
    if (host) await tellHost(host, event);
  };
  return {
    opened: () => tell({ kind: 'open', owner }),
    closed: () => tell({ kind: 'closed', owner }),
    /** Runs `work`, tells what it failed with, and fails with that same value. */
    told: async (work: () => Promise<void>) => {
      try {
        await work();
      } catch (error) {
        await tell({ kind: 'failed', diagnostic: TinfraError.diagnose(error) });
        throw error;
      }
    },
  };
}

/** Serves `names` (all bindings by default) to the workers of a run; see `Tinfra.runtime.host`. */
export async function serveHost(
  state: State,
  names: readonly string[] | undefined,
  { preload, signal, onProgress }: HostOptions,
): Promise<Host> {
  const source = growingHost(state, names, { onProgress });
  const run = await serveRun(source, { signal });
  if (preload?.length)
    await source
      .preload(preload)
      .catch((error: unknown) =>
        closeFailed(signal?.aborted ? signal.reason : error, () => run.close({ failed: true })),
      );
  const host = {
    connection: run.connection,
    close: (options?: CloseOptions) => run.close(options),
    kept: source.kept,
    [Symbol.asyncDispose]: () => run.close(),
    [started]: source.outputs,
    [cancelling]: source.cancel,
    [reported]: () => run.reports(),
  };
  return host;
}
