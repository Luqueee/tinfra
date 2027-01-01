import { Deferred, Effect, Scope } from 'effect';
import { TinfraError } from '../../../errors';
import { missingBinaries, requireBinaries } from '../../../resources';
import type { Resource } from '../../../resources';
import type { ScopeKind } from '../../types';
import { retryable, scopedPlan } from '../hosting';
import type { Binding, growSession, Node, ScopedPlan } from '../hosting';
import type { Lifetime } from '../lifetime';
import { closure, environment, rank } from '../state';
import type { State, ValueEntry } from '../state';
import { build } from './open';
import { checkValueScopes, enterResources, withClients } from './scoped-resources';

type Session = ReturnType<typeof growSession>;

/** What the bindings opened on demand share: one session and one value of each binding. */
export interface Bound {
  readonly state: State;
  readonly session: Session;
  /** Opens only what a session shares: what lives shorter is left to its children. */
  readonly shares: boolean;
  /** Leases without using: the clients of a host's resources live in its workers. */
  readonly hosts: boolean;
  /** What the host of the run answered so far; without a host this process acquires everything. */
  readonly attached: Record<string, Readonly<Record<string, string>>> | undefined;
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
function forget(bound: Bound, name: string, lifetime: Lifetime) {
  return Scope.addFinalizer(
    lifetime.scope,
    Effect.sync(() => {
      bound.all.delete(name);
      bound.shared.delete(name);
      bound.testClients.delete(name);
      bound.started.delete(name);
      Reflect.deleteProperty(bound.outputs, name);
    }),
  );
}

/** Gives an isolated binding its private copy, then the clients made per test. */
function enterScopes(bound: Bound, name: string, plan: ScopedPlan, lifetime: Lifetime) {
  const { state, all, outputs, testClients } = bound;
  const entry = state.entries.get(name);
  const isolate = entry?.kind === 'resource' ? entry.isolate : undefined;
  const enter = (kind: ScopeKind) =>
    enterResources(
      { kind, state, all, outputs, resources: plan.resources, lifetime, testClients },
      { forks: isolate === kind ? [name] : [], deferred: new Map(), clients: [name] },
    );
  return enter('suite').pipe(
    Effect.andThen(Effect.sync(() => bound.shared.set(name, all.get(name)))),
    Effect.andThen(enter('test')),
  );
}

/**
 * The signal that the providers and the application code under a binding take: where the
 * cancellation of its node, and nobody else's, becomes one.
 */
function cancellation(node: Node) {
  return Effect.gen(function* () {
    const controller = new AbortController();
    node.lifetime.cancelled = controller.signal;
    yield* Deferred.await(node.cancel).pipe(
      Effect.flatMap((reason) => Effect.sync(() => controller.abort(reason))),
      Effect.forkChild({ startImmediately: true }),
    );
    return controller;
  });
}

/** Leases the resource through the session, released when the lifetime of the node closes. */
function lease(bound: Bound, node: Node, name: string, plan: ScopedPlan) {
  const { session } = bound;
  return Effect.gen(function* () {
    const { lifetime } = node;
    const release = Effect.suspend(() => session.release(name, lifetime.deadline));
    yield* Scope.addFinalizer(
      lifetime.scope,
      Effect.map(release, (errors) => void lifetime.errors.push(...errors)),
    );
    const resource = plan.resources[name];
    if (!resource) throw new Error(`Planned resource "${name}" is missing`);
    const controller = yield* cancellation(node);
    // What is scoped runs against the copies; what the session shares, against the originals.
    const outputs = plan.deferred.has(name) ? bound.outputs : session.outputs;
    node.repeatable = false;
    yield* session
      .acquire(name, resource, { controller, outputs })
      .pipe(
        Effect.tapError((error) =>
          Effect.sync(() => void (node.repeatable = retryable(resource, error))),
        ),
      );
    bound.started.set(name, resource);
    return resource;
  });
}

/** What this process uses of an open resource: its clients, then its private scopes. */
function present(bound: Bound, name: string, plan: ScopedPlan, lifetime: Lifetime) {
  const { state, session, all, outputs } = bound;
  return Effect.gen(function* () {
    const own = { [name]: outputs[name] ?? {} };
    const opened = yield* withClients(state, plan.resources, own, lifetime);
    for (const [key, value] of opened) all.set(key, session.views.get(key) ?? value);
    if (bound.shares) bound.shared.set(name, all.get(name));
    else yield* enterScopes(bound, name, plan, lifetime);
  });
}

function openResource(bound: Bound, name: string, plan: ScopedPlan): Binding['open'] {
  const { session, attached, outputs } = bound;
  return (node) =>
    Effect.gen(function* () {
      const { lifetime } = node;
      yield* forget(bound, name, lifetime);
      // What the run shares is the host's to release; its clients are still cancelled with the node.
      const borrowed = plan.deferred.has(name) ? undefined : attached;
      const resource = plan.resources[name];
      if (borrowed && resource) {
        session.borrow(name, resource);
        yield* cancellation(node);
      }
      const leased = borrowed ? undefined : yield* lease(bound, node, name, plan);
      outputs[name] = (borrowed ?? session.outputs)[name] ?? {};
      if (!bound.hosts) yield* present(bound, name, plan, lifetime);
      // Not before: a client or a private copy that failed may have written something.
      if (leased) node.repeatable = retryable(leased);
    });
}

/** What the factory of `entry` may receive: nothing that lives shorter than it does. */
function visibleTo({ state, all, shared }: Bound, entry: ValueEntry) {
  const source = entry.scope === 'test' ? all : shared;
  return new Map(
    entry.needs.flatMap((need) => {
      const other = state.entries.get(need);
      const shorter = other?.kind === 'value' && rank[other.scope] > rank[entry.scope];
      return shorter || !source.has(need) ? [] : [[need, source.get(need)] as const];
    }),
  );
}

function openValue(bound: Bound, name: string, entry: ValueEntry): Binding['open'] {
  return (node) =>
    Effect.gen(function* () {
      yield* forget(bound, name, node.lifetime);
      const view = visibleTo(bound, entry);
      // A factory that failed may have written something.
      node.repeatable = false;
      yield* build(name, entry, view, node.lifetime);
      node.repeatable = true;
      bound.all.set(name, view.get(name));
      if (entry.scope !== 'test') bound.shared.set(name, view.get(name));
    });
}

/** A preload opens only resources that the whole run shares, where this process acquires them. */
function checkPreload({ attached }: Bound, scoped: ScopedPlan, names: readonly string[]) {
  if (attached)
    throw new TinfraError('invalid_binding', 'Only the owner of the resources can preload them');
  const refused = names.find(
    (name) => !Object.hasOwn(scoped.resources, name) || scoped.deferred.has(name),
  );
  if (refused !== undefined)
    throw new TinfraError(
      'invalid_binding',
      `Cannot preload "${refused}": it is not a resource that the whole run shares`,
    );
}

/** What `name` is and needs, from the declaration of a value or the plan of a resource. */
function declared(state: State, scoped: ScopedPlan, name: string) {
  const entry = state.entries.get(name);
  const value = entry?.kind === 'value' ? entry : undefined;
  return {
    value,
    needs: value ? value.needs : (scoped.dependencies.get(name) ?? []),
    // What does not live as long as a session belongs to the child that asks for it.
    sessionLong: value ? value.scope === 'session' : !scoped.deferred.has(name),
  };
}

/** Validates everything `names` asks for before anything starts; what is needed comes first. */
export function define(bound: Bound, names: readonly string[], preloading = false) {
  const { state, shares, attached } = bound;
  const needed = closure(state, names);
  const scoped = scopedPlan(environment(state), needed.resources);
  if (preloading) checkPreload(bound, scoped, names);
  checkValueScopes(state, scoped, needed.values);
  const own = attached ? [...scoped.deferred.keys()] : Object.keys(scoped.resources);
  // A session leaves to its children what lives shorter than it does, with the check of its binaries.
  const starts: ReadonlySet<string> = new Set(shares ? (attached ? [] : scoped.shared) : own);
  // Only what this process starts: what that needs and it borrows is not its business.
  requireBinaries(
    missingBinaries(
      Object.fromEntries(Object.entries(scoped.resources).filter(([name]) => starts.has(name))),
    ),
  );
  const plan = new Map<string, Binding>();
  const seen = new Set<string>();
  const visit = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const { value, needs, sessionLong } = declared(state, scoped, name);
    for (const need of needs) visit(need);
    if (shares && !sessionLong) return;
    const open = value ? openValue(bound, name, value) : openResource(bound, name, scoped);
    plan.set(name, { needs, open });
  };
  for (const name of names) visit(name);
  return plan;
}
