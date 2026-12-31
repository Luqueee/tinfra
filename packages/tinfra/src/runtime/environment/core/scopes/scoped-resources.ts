import { Effect, Scope } from 'effect';
import { external } from '../../../resources/providers';
import { failuresAfter, TinfraError } from '../../../errors';
import type { Environment } from '../../../resources';
import type { ScopeKind, SessionOutputs } from '../../types';
import { acquire } from '../hosting';
import type { Acquired, ScopedPlan } from '../hosting';
import { fork } from '../isolation';
import type { ForkParts } from '../isolation';
import { attemptOwned, disposeOf, own } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { rank } from '../state';
import type { State } from '../state';
import type { Values } from './open';
export function withClients(
  state: State,
  resources: Environment,
  outputs: Readonly<Record<string, Readonly<Record<string, string>>>>,
  lifetime: Lifetime,
) {
  return Effect.gen(function* () {
    const all: Values = new Map();
    // Clients of different bindings do not depend on each other: they close at the same time.
    const clients = yield* Scope.fork(lifetime.scope, 'parallel');
    for (const [name, ownOutputs] of Object.entries(outputs)) {
      const entry = state.entries.get(name);
      const resource = resources[name];
      if (
        entry?.kind !== 'resource' ||
        !entry.client ||
        entry.clientScope === 'test' ||
        entry.isolate ||
        !resource
      ) {
        all.set(name, ownOutputs);
        continue;
      }
      const clientFactory = entry.client;
      const client = yield* own(
        lifetime,
        attemptOwned(lifetime, (signal) =>
          clientFactory(ownOutputs, resource, {
            signal,
            outputRoot: state.outputRoot ?? '.tinfra',
            ...(state.outputProject === undefined ? {} : { outputProject: state.outputProject }),
          }),
        ),
        disposeOf,
        { what: `The client of "${name}"`, scope: clients },
      );
      all.set(name, { ...ownOutputs, client });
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
    );
    const fresh = newOutputs(owned.outputs, parts.outputs);
    const values = yield* withClients(parts.state, parts.resources, fresh, parts.lifetime);
    Object.assign(parts.outputs, fresh);
    for (const [name, value] of values) parts.all.set(name, owned.views?.get(name) ?? value);
  });
}

function newOutputs(outputs: SessionOutputs, known: SessionOutputs): SessionOutputs {
  return Object.fromEntries(
    Object.entries(outputs).filter(([name]) => !Object.hasOwn(known, name)),
  );
}

function testClient(parts: ForkParts, name: string, clients: Scope.Scope) {
  return Effect.gen(function* () {
    const entry = parts.state.entries.get(name);
    const resource = parts.resources[name];
    const outputs = parts.outputs[name];
    if (
      entry?.kind !== 'resource' ||
      entry.clientScope !== 'test' ||
      !entry.client ||
      !resource ||
      !outputs ||
      parts.testClients?.has(name)
    )
      return;
    const clientFactory = entry.client;
    const client = yield* own(
      parts.lifetime,
      attemptOwned(parts.lifetime, (signal) =>
        clientFactory(outputs, resource, {
          signal,
          outputRoot: parts.state.outputRoot ?? '.tinfra',
          ...(parts.state.outputProject === undefined
            ? {}
            : { outputProject: parts.state.outputProject }),
        }),
      ),
      disposeOf,
      { what: `The client of "${name}"`, interruptible: true, scope: clients },
    );
    parts.all.set(name, { ...outputs, client });
    parts.testClients?.add(name);
  });
}

function testClients(parts: ForkParts, names: readonly string[]) {
  return Effect.gen(function* () {
    if (parts.kind !== 'test') return;
    const clients = yield* Scope.fork(parts.lifetime.scope, 'parallel');
    for (const name of names) yield* testClient(parts, name, clients);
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
