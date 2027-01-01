import { Effect, Scope } from 'effect';
import { bounded, releaseLate, startupTimeout, unlessExpired } from '../../../resources';
import type { Environment, Isolation, IsolationScope, Resource, Startup } from '../../../resources';
import { own, ownClients, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { clientsFor } from '../state';
import type { State } from '../state';
import type { ScopeKind } from '../../types';
import { forkTimeoutMs, settle } from './settle';

/** What forking needs of a scope that is being opened. */
export interface ForkParts {
  readonly kind: ScopeKind;
  readonly state: State;
  readonly all: Map<string, unknown>;
  readonly outputs: Record<string, Readonly<Record<string, string>>>;
  readonly resources: Environment;
  readonly lifetime: Lifetime;
  readonly testClients?: Set<string>;
  /** In a scope that grows: what has its copy, and what failed and stays failed. */
  readonly forked?: Set<string>;
  readonly failed?: Map<string, unknown>;
  readonly parent?: { readonly kind: ScopeKind };
}

/** Whether a scope of `kind` opened in `parent` is where an `isolate` binding gets its copy. */
function forksHere(
  isolate: 'suite' | 'test',
  kind: ScopeKind,
  parent?: ForkParts['parent'],
): boolean {
  return isolate === kind || (kind === 'test' && parent?.kind === 'session');
}

interface Binding {
  readonly name: string;
  readonly isolate: IsolationScope;
  readonly isolation: Isolation;
  readonly shared: Readonly<Record<string, string>>;
  readonly ms: number;
  readonly keep: 'on-failure' | undefined;
  readonly scope: Scope.Scope;
}

/** A private copy, owned by its scope from before it arrives: one given up is still removed, once. */
function copyOf(lifetime: Lifetime, { name, isolate, isolation, shared, ms, ...owned }: Binding) {
  const copy = ({ expired, inTime }: Required<Startup<ReturnType<typeof startupTimeout>>>) =>
    Effect.gen(function* () {
      const forking = yield* own(
        lifetime,
        Effect.sync(() =>
          (async () => isolation.fork(shared, { scope: isolate, signal: expired }))(),
        ),
        (work, deadline) =>
          releaseLate(work, (made) =>
            settle(made, deadline.signal, { name, failed: lifetime.failed, keep: owned.keep }),
          ),
        { what: `The copy of "${name}"`, scope: owned.scope },
      );
      const made = yield* unlessExpired(forking, expired);
      yield* inTime;
      return made;
    });
  return bounded(ms, copy, (limit) =>
    startupTimeout(`The copy of "${name}"`, limit, 'isolation'),
  ).pipe(
    Effect.mapError((cause) =>
      cause instanceof SessionError ? cause : new SessionError({ cause }),
    ),
  );
}

/** Gives one isolated binding its private copy, owned by `copies` in the lifetime of `parts`. */
function forkOne(parts: ForkParts, name: string, resource: Resource, copies: Scope.Scope) {
  const { all, lifetime } = parts;
  return Effect.gen(function* () {
    const entry = parts.state.entries.get(name);
    const { isolation } = resource;
    if (entry?.kind !== 'resource' || !entry.isolate || !isolation) return;
    const { isolate } = entry;
    const clients = clientsFor(resource, entry.clients);
    if (!forksHere(isolate, parts.kind, parts.parent)) return;
    const shared = parts.outputs[name];
    if (!shared) throw new Error(`Missing shared outputs for isolated binding "${name}"`);
    // A copy goes after its client, but independently of the other copies.
    const scope = yield* Scope.fork(copies, 'sequential');
    const copy = yield* copyOf(lifetime, {
      name,
      isolate,
      isolation,
      shared,
      ms: resource.startupTimeoutMs ?? forkTimeoutMs,
      keep: entry.keep,
      scope,
    });
    // The clients of the copy close together, before the copy goes.
    const view =
      clients.length && entry.clientScope !== 'test'
        ? yield* ownClients(lifetime, {
            name,
            resource,
            outputs: copy.outputs,
            clients,
            state: parts.state,
            scope: yield* Scope.fork(scope, 'parallel'),
          })
        : copy.outputs;
    parts.outputs[name] = copy.outputs;
    all.set(name, view);
  });
}

/** Replaces the shared outputs of isolated bindings with private copies. */
export function fork(parts: ForkParts, resources: readonly string[]) {
  return Effect.gen(function* () {
    if (!resources.length) return;
    const copies = yield* Scope.fork(parts.lifetime.scope, 'parallel');
    for (const name of resources) {
      const resource = parts.resources[name];
      if (!resource || parts.forked?.has(name)) continue;
      yield* forkOne(parts, name, resource, copies).pipe(
        Effect.tapError((error) => Effect.sync(() => parts.failed?.set(name, error.cause))),
      );
      parts.forked?.add(name);
    }
  });
}
