import { Effect, Scope } from 'effect';
import { external } from '../../../resources/providers';
import { failuresAfter, listedFailures, TinfraError } from '../../../errors';
import type { Environment } from '../../../resources';
import type { ScopeKind, SessionOutputs } from '../../types';
import { acquire, heeding } from '../hosting';
import type { Acquired, ScopedPlan } from '../hosting';
import { fork } from '../isolation';
import type { ForkParts } from '../isolation';
import { attemptOwned, own, ownClients, ownViews } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { clientsFor, rank } from '../state';
import type { State } from '../state';
import type { Values } from './open';
/** The id of the resource that `failure` says could not be acquired. */
function failedResource(failure: unknown): string | undefined {
  const failed = failure instanceof TinfraError && failure.code === 'resource_failed';
  return failed && 'id' in failure ? String(failure.id) : undefined;
}

export function withClients(
  state: State,
  resources: Environment,
  outputs: Readonly<Record<string, Readonly<Record<string, string>>>>,
  { lifetime, failed }: Pick<ForkParts, 'lifetime' | 'failed'>,
) {
  return Effect.gen(function* () {
    const all: Values = new Map();
    // Clients of different bindings do not depend on each other: they close at the same time.
    const clients = yield* Scope.fork(lifetime.scope, 'parallel');
    for (const [name, ownOutputs] of Object.entries(outputs)) {
      const entry = state.entries.get(name);
      const resource = resources[name];
      const made =
        entry?.kind !== 'resource' || entry.clientScope === 'test' || entry.isolate || !resource
          ? []
          : clientsFor(resource, entry.clients);
      if (!resource || !made.length) {
        all.set(name, ownOutputs);
        continue;
      }
      const request = { name, resource, outputs: ownOutputs, clients: made };
      const view = yield* ownClients(lifetime, { ...request, state, scope: clients }).pipe(
        Effect.tapError((error) => Effect.sync(() => failed?.set(name, error.cause))),
      );
      all.set(name, view);
    }
    return all;
  });
}
function borrow(resources: Environment, outputs: SessionOutputs): Environment {
  return {
    ...resources,
    ...Object.fromEntries(Object.entries(outputs).map(([name, value]) => [name, external(value)])),
  };
}

/** What a scope knows of its own resources. */
interface Downed {
  readonly failed: ReadonlyMap<string, unknown>;
  readonly forked: ReadonlySet<string>;
  readonly outputs: SessionOutputs;
  readonly state: State;
}

/**
 * The first of what was asked for, or of what it depends on, that failed. A dependency that is up
 * only lost its client, and what depends on it still reaches it.
 */
export function brokenIn(
  { failed, forked, outputs, state }: Downed,
  asked: readonly string[],
  dependencies: readonly string[],
) {
  const down = (name: string) => {
    const entry = state.entries.get(name);
    const uncopied = entry?.kind === 'resource' && entry.isolate && !forked.has(name);
    return failed.has(name) && (uncopied || !Object.hasOwn(outputs, name));
  };
  return asked.find((name) => failed.has(name)) ?? dependencies.find(down);
}

export function checkValueScopes(state: State, plan: ScopedPlan, values: readonly string[]) {
  for (const name of values) {
    const entry = state.entries.get(name);
    if (entry?.kind !== 'value') continue;
    for (const need of entry.needs) {
      const scope = plan.deferred.get(need);
      if (scope && rank[scope] > rank[entry.scope])
        throw new TinfraError(
          'scope_violation',
          `Binding "${name}" (${entry.scope}) cannot need "${need}": it changes per ${scope}`,
        );
    }
  }
}

/**
 * Starts a session for `lifetime` that a cancelled opening stops. A session listens to its signal for
 * as long as it lives, and what is up must outlive what uses it, so it hears nothing once started.
 */
function starting(lifetime: Lifetime, start: (signal: AbortSignal) => Promise<Acquired>) {
  return attemptOwned(lifetime, (signal) => {
    const cancelled = new AbortController();
    const abort = () => cancelled.abort(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    return start(cancelled.signal)
      .catch((error: unknown) => {
        if (!cancelled.signal.aborted) throw error;
        // The opening reports why it was cancelled; only what that could not undo is news.
        lifetime.errors.push(...failuresAfter(error, signal.reason));
        throw signal.reason;
      })
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

function startScoped(parts: ForkParts, roots: readonly string[]) {
  return Effect.gen(function* () {
    if (!roots.length) return;
    const resources = borrow(parts.resources, parts.outputs);
    const owned = yield* own(
      parts.lifetime,
      starting(parts.lifetime, (signal) =>
        acquire(resources, roots, {
          capabilities: parts.state.capabilities,
          cleanupTimeoutMs: parts.state.cleanupTimeoutMs,
          signal,
        }),
      ),
      (started, deadline) => started.release(undefined, deadline),
    ).pipe(
      Effect.tapError(({ cause }) =>
        Effect.sync(() => {
          // Only what failed: the others of the batch were released and can be asked for again.
          for (const failure of listedFailures(cause)) {
            const id = failedResource(failure);
            if (id !== undefined) parts.failed?.set(id, failure);
          }
        }),
      ),
    );
    const { scope, lost } = parts.lifetime;
    const { live } = owned;
    if (lost && live) {
      const told = heeding(live, () => lost.abort(live.death()));
      yield* Effect.forkIn(told, scope, { startImmediately: true });
    }
    yield* publish(parts, owned);
  });
}

/**
 * Gives the scope what it just started. It is up whatever happens to its clients, so its outputs are
 * there before any of them: a client that fails makes none of them start again.
 */
function publish(parts: ForkParts, owned: Acquired) {
  return Effect.gen(function* () {
    const fresh = newOutputs(owned.outputs, parts.outputs);
    Object.assign(parts.outputs, fresh);
    // Every other client is opened too, and the first failure is the one the caller receives.
    const opened = Object.entries(fresh).map(([name, outputs]) =>
      withClients(parts.state, parts.resources, { [name]: outputs }, parts).pipe(
        Effect.tap((made) =>
          Effect.sync(() => parts.all.set(name, owned.views?.get(name) ?? made.get(name))),
        ),
        Effect.result,
      ),
    );
    for (const result of yield* Effect.all(opened)) yield* Effect.fromResult(result);
  });
}

function newOutputs(outputs: SessionOutputs, known: SessionOutputs): SessionOutputs {
  return Object.fromEntries(
    Object.entries(outputs).filter(([name]) => !Object.hasOwn(known, name)),
  );
}

interface Scopes {
  readonly clients: Scope.Scope;
  readonly views: Effect.Effect<Scope.Scope>;
}

type ResourceEntry = Extract<ReturnType<State['entries']['get']>, { kind: 'resource' }>;

/** The clients that are made for each test that asks, and its views of those it has. */
function consumerClients(
  parts: ForkParts,
  { name, entry, scopes }: { name: string; entry: ResourceEntry; scopes: Scopes },
) {
  const { clientScope } = entry;
  const resource = parts.resources[name];
  const outputs = parts.outputs[name];
  const clients = resource ? clientsFor(resource, entry.clients) : [];
  const views = clients.some((client) => client.scoped);
  return Effect.gen(function* () {
    if (clientScope === 'test' && resource && outputs && clients.length) {
      const request = { name, resource, outputs, clients, state: parts.state };
      const made = { ...request, scope: scopes.clients, interruptible: true };
      parts.all.set(name, yield* ownClients(parts.lifetime, made));
    }
    if (views) {
      const scope = yield* scopes.views;
      const request = { name, clients, record: parts.all.get(name), scope, interruptible: true };
      parts.all.set(name, yield* ownViews(parts.lifetime, request));
    }
    return clientScope === 'test' || views;
  });
}

/** Gives a test, or a script, the clients made for it and its views of the shared ones. */
function testClient(parts: ForkParts, name: string, scopes: Scopes) {
  return Effect.gen(function* () {
    const entry = parts.state.entries.get(name);
    if (entry?.kind !== 'resource' || !parts.outputs[name]) return;
    if (!parts.resources[name] || parts.testClients?.has(name)) return;
    const given = yield* consumerClients(parts, { name, entry, scopes }).pipe(
      Effect.tapError((error) => Effect.sync(() => parts.failed?.set(name, error.cause))),
    );
    if (given) parts.testClients?.add(name);
  });
}

function testClients(parts: ForkParts, names: readonly string[]) {
  return Effect.gen(function* () {
    if (parts.kind !== 'test') return;
    const clients = yield* Scope.fork(parts.lifetime.scope, 'parallel');
    // Forked after that of the clients, so closed before it; only once something has a view.
    const views = yield* Effect.cached(Scope.fork(parts.lifetime.scope, 'parallel'));
    for (const name of names) yield* testClient(parts, name, { clients, views });
  });
}

export function enterResources(
  parts: ForkParts,
  requested: {
    readonly forks: readonly string[];
    readonly deferred: ReadonlyMap<string, ScopeKind>;
    readonly clients: readonly string[];
  },
) {
  return Effect.gen(function* () {
    yield* fork(parts, requested.forks);
    const roots: string[] = [];
    for (const [name, scope] of requested.deferred) {
      if (Object.hasOwn(parts.outputs, name)) continue;
      if (scope === parts.kind || (parts.kind === 'test' && parts.parent?.kind === 'session'))
        roots.push(name);
      else if (rank[scope] < rank[parts.kind])
        throw new TinfraError(
          'missing_resource',
          `Resource "${name}" was not opened in its ${scope} scope`,
        );
    }
    yield* startScoped(parts, roots);
    yield* testClients(parts, requested.clients);
  });
}
