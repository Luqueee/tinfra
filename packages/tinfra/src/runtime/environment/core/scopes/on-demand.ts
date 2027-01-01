import { Effect } from 'effect';
import { combineFailures, TinfraError } from '../../../errors';
import { cleanupDeadline } from '../../../resources';
import { attachHost } from '../../../execution/runners/exchange';
import type { Environment, Resource } from '../../../resources';
import type { CloseOptions, Deadline, StartOptions } from '../../types';
import { closeChecked, demandGraph, growSession, guard, onDeath, scopedPlan } from '../hosting';
import { run, SessionError } from '../lifetime';
import { closure, environment } from '../state';
import type { State } from '../state';
import { define } from './bindings';
import type { Bound } from './bindings';

/** The bindings while they are in use. */
interface Running {
  readonly bound: Bound;
  readonly graph: ReturnType<typeof demandGraph>;
  readonly cleanupTimeoutMs: number | undefined;
  /** Reports unused bindings as a list also when there is only one. */
  readonly listed: boolean;
  /** The host of a managed run, which this process asks instead of acquiring what is shared. */
  readonly link: ReturnType<typeof attachHost> | undefined;
  closed?: Promise<void>;
}

const finished = ({ bound }: Running) =>
  new TinfraError(
    'scope_violation',
    bound.shares
      ? 'Cannot use a binding of a session that has closed'
      : 'Cannot use a binding after its test has finished',
  );

const alive = (running: Running) =>
  Effect.suspend(() => {
    const { bound, closed } = running;
    const cause = bound.session.death() ?? (closed ? finished(running) : undefined);
    return cause ? Effect.fail(new SessionError({ cause })) : Effect.void;
  });

/** Opens what is planned and not yet open, and returns the names of the whole plan. */
function openPlan(
  running: Running,
  names: readonly string[],
  planned: () => ReturnType<typeof define>,
) {
  const { bound, graph } = running;
  return Effect.gen(function* () {
    // Planned first: what cannot be planned makes the host start nothing.
    const plan = yield* Effect.try({
      try: planned,
      catch: (cause) => new SessionError({ cause }),
    });
    // A dead session is the failure of whoever was waiting for it.
    yield* Effect.tryPromise({
      try: () => askFor(running, names),
      catch: (cause) => new SessionError({ cause: bound.session.death() ?? cause }),
    });
    yield* graph
      .request(plan)
      .pipe(
        Effect.mapError((cause) => new SessionError({ cause: bound.session.death() ?? cause })),
      );
    return [...plan.keys()];
  });
}

/** Asks the host of the run for what of `names` is not yet known here. */
async function askFor({ bound, link }: Running, names: readonly string[]) {
  const { state, attached } = bound;
  if (!link || !attached) return;
  const needed = closure(state, names).resources;
  const unknown = Object.keys(scopedPlan(environment(state), needed).resources).filter(
    (name) => !Object.hasOwn(attached, name),
  );
  if (unknown.length) Object.assign(attached, await link.acquire(unknown));
}

function get(running: Running, names: readonly string[]) {
  const { bound, graph } = running;
  return run(
    Effect.gen(function* () {
      yield* alive(running);
      const planned = names.every((name) => graph.has(name))
        ? []
        : yield* openPlan(running, names, () => define(bound, names));
      yield* alive(running);
      // Not before: a request that failed asked for nothing that `expect` has to check.
      graph.promote([...planned, ...names]);
      return names.map((name) => bound.all.get(name));
    }),
  );
}

/** Opens shared resources ahead of any request: they stay up, and count as not asked for. */
function preload(running: Running, names: readonly string[]) {
  return run(
    Effect.gen(function* () {
      yield* alive(running);
      yield* openPlan(running, names, () => define(running.bound, names, true));
      yield* alive(running);
    }),
  );
}

/** The resources that were asked for, in the order they were declared. */
function startedResources({ bound, graph }: Running): Environment {
  const resources: Record<string, Resource> = {};
  for (const name of bound.state.entries.keys()) {
    const resource = bound.started.get(name);
    if (resource && graph.used(name)) resources[name] = resource;
  }
  return resources;
}

/** `primary` is the error the caller is already throwing, which is not reported twice. */
async function close(running: Running, how: CloseOptions, primary: unknown, deadline: Deadline) {
  const { listed } = running;
  const { session } = running.bound;
  running.link?.close(finished(running));
  // Before `expect`: nothing may still be starting while the bindings are checked.
  running.graph.stop(finished(running));
  const failed = how.failed === true || session.death() !== undefined;
  const checked = { failed, deadline, listed };
  await closeChecked(startedResources(running), session.outputs, checked, async () => {
    // From here on a resource that dies is one being released.
    session.close();
    const errors = await Effect.runPromise(running.graph.close(how, deadline));
    // Read last: it may have died while `expect` ran.
    const death = session.death();
    const failures = death && !Object.is(death, primary) ? [death, ...errors] : errors;
    if (failures.length) throw combineFailures(failures, 'Failed closing the bindings');
  });
}

interface OnDemandOptions {
  /** Whether a request made after a failed one was cleanly released tries again. */
  readonly retries?: boolean;
  /** Opens only what a session shares: what lives shorter is left to its children. */
  readonly shares?: boolean;
  /** For the host of a run, which shares its resources without using them: no clients here. */
  readonly hosts?: boolean;
  /** Reports unused bindings as a list also when there is only one, as a script is told. */
  readonly listed?: boolean;
  /** The connection of the host of a managed run, which serves what the run shares. */
  readonly connection?: string | undefined;
  readonly onProgress?: StartOptions['onProgress'];
}

/**
 * The bindings of a script, of a test without `needs` or of a session. One session grows as they are
 * asked for, and `close` releases all of it.
 */
export function onDemand(state: State, options: OnDemandOptions = {}) {
  const { retries = true, shares = false, hosts = false, listed = false } = options;
  const { connection, onProgress } = options;
  const { capabilities, cleanupTimeoutMs } = state;
  const progress = onProgress ? { onProgress } : {};
  const session = growSession({ capabilities, cleanupTimeoutMs, ...progress });
  const bound: Bound = {
    state,
    session,
    shares,
    hosts,
    attached: connection === undefined ? undefined : {},
    all: new Map(),
    shared: new Map(),
    outputs: {},
    testClients: new Set(),
    started: new Map(),
  };
  const { concurrency } = session;
  const graph = demandGraph({ concurrency, timeoutMs: cleanupTimeoutMs, retries });
  const link =
    connection === undefined ? undefined : attachHost(connection, (error) => session.lose(error));
  const running: Running = { bound, graph, cleanupTimeoutMs, listed, link };
  return {
    all: bound.all,
    outputs: bound.outputs,
    get: (names: readonly string[]) => get(running, names),
    death: session.death,
    kept: session.kept,
    preload: (names: readonly string[]) => preload(running, names),
    guard: <A>(work: () => Promise<A>) => guard(session, work),
    onDeath: (tell: () => void) => onDeath(session, tell),
    /** Cancels what is still being acquired; what is up stays until `close`. */
    cancel: (reason: unknown) => {
      link?.close(reason);
      graph.stop(reason);
    },
    close: (how: CloseOptions, primary?: unknown, deadline?: Deadline) =>
      (running.closed ??= close(
        running,
        how,
        primary,
        deadline ?? cleanupDeadline(running.cleanupTimeoutMs),
      )),
  };
}
