import { Deferred, Effect, Scope } from 'effect';
import { combineFailures, TinfraError } from '../../../errors';
import { cleanupDeadline, missingBinaries, requireBinaries } from '../../../resources';
import type { Environment, Resource } from '../../../resources';
import type { CloseOptions, ScopeKind } from '../../types';
import {
  closeChecked,
  demandGraph,
  growSession,
  guard,
  onDeath,
  retryable,
  scopedPlan,
} from '../hosting';
import type { Binding, Node, ScopedPlan } from '../hosting';
import { run, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { closure, environment, rank } from '../state';
import type { State, ValueEntry } from '../state';
import { checkValueScopes, enterResources, withClients } from './scoped-resources';
import { build } from './values';

const finished = () =>
  new TinfraError('scope_violation', 'Cannot use a binding after its test has finished');

type Session = ReturnType<typeof growSession>;

/** What the bindings of one script share: one session and one value of each binding. */
interface Script {
  readonly state: State;
  readonly session: Session;
  /** What the script, and whatever lives as short as it does, sees. */
  readonly all: Map<string, unknown>;
  /** The same for values that outlive a test: without the clients made per test. */
  readonly shared: Map<string, unknown>;
  /** The outputs the bindings see: those of isolated ones are their private copies. */
  readonly outputs: Record<string, Readonly<Record<string, string>>>;
  readonly testClients: Set<string>;
  readonly started: Map<string, Resource>;
}

/** Forgets the binding when its lifetime closes; added first, so it runs last. */
function forget(script: Script, name: string, lifetime: Lifetime) {
  return Scope.addFinalizer(
    lifetime.scope,
    Effect.sync(() => {
      script.all.delete(name);
      script.shared.delete(name);
      script.testClients.delete(name);
      script.started.delete(name);
      Reflect.deleteProperty(script.outputs, name);
    }),
  );
}

/** Gives an isolated binding its private copy, then the clients made per test. */
function enterScopes(script: Script, name: string, plan: ScopedPlan, lifetime: Lifetime) {
  const { state, all, outputs, testClients } = script;
  const entry = state.entries.get(name);
  const isolate = entry?.kind === 'resource' ? entry.isolate : undefined;
  const enter = (kind: ScopeKind) =>
    enterResources(
      { kind, state, all, outputs, resources: plan.resources, lifetime, testClients },
      { forks: isolate === kind ? [name] : [], deferred: new Map(), clients: [name] },
    );
  return enter('suite').pipe(
    Effect.andThen(Effect.sync(() => script.shared.set(name, all.get(name)))),
    Effect.andThen(enter('test')),
  );
}

/** Acquires through the session, under a signal that only this binding's cancellation aborts. */
function acquire(script: Script, node: Node, name: string, plan: ScopedPlan) {
  const { session } = script;
  return Effect.gen(function* () {
    const resource = plan.resources[name];
    if (!resource) throw new Error(`Planned resource "${name}" is missing`);
    // The session and the providers take a signal: this is where the cancellation becomes one.
    const controller = new AbortController();
    // What is built on top of the lease, such as its clients, is cancelled by it too.
    node.lifetime.cancelled = controller.signal;
    yield* Deferred.await(node.cancel).pipe(
      Effect.flatMap((reason) => Effect.sync(() => controller.abort(reason))),
      Effect.forkChild({ startImmediately: true }),
    );
    // What is scoped runs against the copies; what the session shares, against the originals.
    const outputs = plan.deferred.has(name) ? script.outputs : session.outputs;
    node.repeatable = false;
    yield* session
      .acquire(name, resource, { controller, outputs })
      .pipe(
        Effect.tapError((error) =>
          Effect.sync(() => void (node.repeatable = retryable(resource, error))),
        ),
      );
    script.started.set(name, resource);
    return resource;
  });
}

function openResource(script: Script, name: string, plan: ScopedPlan): Binding['open'] {
  const { state, session, all, outputs } = script;
  return (node) =>
    Effect.gen(function* () {
      const { lifetime } = node;
      yield* forget(script, name, lifetime);
      const release = Effect.suspend(() => session.release(name, lifetime.deadline));
      yield* Scope.addFinalizer(
        lifetime.scope,
        Effect.map(release, (errors) => void lifetime.errors.push(...errors)),
      );
      const resource = yield* acquire(script, node, name, plan);
      const own = session.outputs[name] ?? {};
      outputs[name] = own;
      const opened = yield* withClients(state, plan.resources, { [name]: own }, lifetime);
      for (const [key, value] of opened) all.set(key, value);
      yield* enterScopes(script, name, plan, lifetime);
      // Not before: a client or a private copy that failed may have written something.
      node.repeatable = retryable(resource);
    });
}

/** What the factory of `entry` may receive: nothing that lives shorter than it does. */
function visibleTo({ state, all, shared }: Script, entry: ValueEntry) {
  const source = entry.scope === 'test' ? all : shared;
  return new Map(
    entry.needs.flatMap((need) => {
      const other = state.entries.get(need);
      const shorter = other?.kind === 'value' && rank[other.scope] > rank[entry.scope];
      return shorter || !source.has(need) ? [] : [[need, source.get(need)] as const];
    }),
  );
}

function openValue(script: Script, name: string, entry: ValueEntry): Binding['open'] {
  return (node) =>
    Effect.gen(function* () {
      yield* forget(script, name, node.lifetime);
      const view = visibleTo(script, entry);
      // A factory that failed may have written something.
      node.repeatable = false;
      yield* build(name, entry, view, node.lifetime);
      node.repeatable = true;
      script.all.set(name, view.get(name));
      if (entry.scope !== 'test') script.shared.set(name, view.get(name));
    });
}

/** Validates everything `names` asks for before anything starts; what is needed comes first. */
function define(script: Script, names: readonly string[]) {
  const { state } = script;
  const needed = closure(state, names);
  const scoped = scopedPlan(environment(state), needed.resources);
  checkValueScopes(state, scoped, needed.values);
  requireBinaries(missingBinaries(scoped.resources));
  const plan = new Map<string, Binding>();
  const visit = (name: string) => {
    if (plan.has(name)) return;
    const entry = state.entries.get(name);
    const value = entry?.kind === 'value' ? entry : undefined;
    const needs = value ? value.needs : (scoped.dependencies.get(name) ?? []);
    for (const need of needs) visit(need);
    const open = value ? openValue(script, name, value) : openResource(script, name, scoped);
    plan.set(name, { needs, open });
  };
  for (const name of names) visit(name);
  return plan;
}

/** One script while it runs. */
interface Running {
  readonly script: Script;
  readonly graph: ReturnType<typeof demandGraph>;
  readonly cleanupTimeoutMs: number | undefined;
  closed?: Promise<void>;
}

const alive = ({ script, closed }: Running) =>
  Effect.suspend(() => {
    const cause = script.session.death() ?? (closed ? finished() : undefined);
    return cause ? Effect.fail(new SessionError({ cause })) : Effect.void;
  });

function get(running: Running, names: readonly string[]) {
  const { script, graph } = running;
  return run(
    Effect.gen(function* () {
      yield* alive(running);
      if (!names.every((name) => graph.has(name))) {
        const plan = yield* Effect.try({
          try: () => define(script, names),
          catch: (cause) => new SessionError({ cause }),
        });
        // A dead session is the failure of whoever was waiting for it.
        yield* graph
          .request(plan)
          .pipe(
            Effect.mapError(
              (cause) => new SessionError({ cause: script.session.death() ?? cause }),
            ),
          );
      }
      yield* alive(running);
      return names.map((name) => script.all.get(name));
    }),
  );
}

/** The resources that are up for good, in the order they were declared. */
function startedResources({ script, graph }: Running): Environment {
  const resources: Record<string, Resource> = {};
  for (const name of script.state.entries.keys()) {
    const resource = script.started.get(name);
    if (resource && graph.has(name)) resources[name] = resource;
  }
  return resources;
}

/** `primary` is the error the caller is already throwing, which is not reported twice. */
async function close(running: Running, how: CloseOptions, primary: unknown) {
  const { session } = running.script;
  // Before `expect`: nothing may still be starting while the script is checked.
  running.graph.stop(finished());
  const deadline = cleanupDeadline(running.cleanupTimeoutMs);
  const checked = { failed: how.failed === true || session.death() !== undefined, deadline };
  await closeChecked(startedResources(running), session.outputs, checked, async () => {
    // From here on a resource that dies is one being released.
    session.close();
    const errors = await Effect.runPromise(running.graph.close(how, deadline));
    // Read last: it may have died while `expect` ran.
    const death = session.death();
    const failures = death && !Object.is(death, primary) ? [death, ...errors] : errors;
    if (failures.length) throw combineFailures(failures, 'Failed closing standalone test bindings');
  });
}

/**
 * The bindings of one script: a test without `needs` or a stack. One session grows as they are
 * asked for, and `close` releases all of it. With `retries`, a request made after a failed one was
 * cleanly released tries again.
 */
export function onDemand(state: State, { retries = true }: { readonly retries?: boolean } = {}) {
  const { capabilities, cleanupTimeoutMs } = state;
  const session = growSession({ capabilities, cleanupTimeoutMs });
  const script: Script = {
    state,
    session,
    all: new Map(),
    shared: new Map(),
    outputs: {},
    testClients: new Set(),
    started: new Map(),
  };
  const { concurrency } = session;
  const graph = demandGraph({ concurrency, timeoutMs: cleanupTimeoutMs, retries });
  const running: Running = { script, graph, cleanupTimeoutMs };
  return {
    get: (names: readonly string[]) => get(running, names),
    guard: <A>(work: () => Promise<A>) => guard(session, work),
    onDeath: (tell: () => void) => onDeath(session, tell),
    /** Cancels what is still being acquired; what is up stays until `close`. */
    cancel: (reason: unknown) => graph.stop(reason),
    close: (how: CloseOptions, primary?: unknown) =>
      (running.closed ??= close(running, how, primary)),
  };
}
