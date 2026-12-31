import { Effect, Scope } from 'effect';
import type { Environment, Resource } from '../../../resources';
import { attempt, attemptOwned, disposeOf, own } from '../lifetime';
import type { Lifetime } from '../lifetime';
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

/** Gives one isolated binding its private copy, owned by `copies` in the lifetime of `parts`. */
function forkOne(parts: ForkParts, name: string, resource: Resource, copies: Scope.Scope) {
  const { all, lifetime } = parts;
  return Effect.gen(function* () {
    const entry = parts.state.entries.get(name);
    const { isolation } = resource;
    if (entry?.kind !== 'resource' || !entry.isolate || !isolation) return;
    const { isolate, client: clientFactory } = entry;
    if (!forksHere(isolate, parts.kind, parts.parent)) return;
    const shared = parts.outputs[name];
    if (!shared) throw new Error(`Missing shared outputs for isolated binding "${name}"`);
    // A copy goes after its client, but independently of the other copies.
    const scope = yield* Scope.fork(copies, 'sequential');
    const copy = yield* own(
      lifetime,
      attempt(() =>
        isolation.fork(shared, {
          scope: isolate,
          signal: AbortSignal.timeout(resource.timeoutMs ?? forkTimeoutMs),
        }),
      ),
      (value, deadline) =>
        settle(value, deadline.signal, { name, failed: lifetime.failed, keep: entry.keep }),
      { what: `The copy of "${name}"`, scope },
    );
    const client =
      clientFactory && entry.clientScope !== 'test'
        ? yield* own(
            lifetime,
            attemptOwned(lifetime, (signal) =>
              clientFactory(copy.outputs, resource, {
                signal,
                outputRoot: parts.state.outputRoot ?? '.tinfra',
                ...(parts.state.outputProject === undefined
                  ? {}
                  : { outputProject: parts.state.outputProject }),
              }),
            ),
            disposeOf,
            { what: `The client of "${name}"`, scope },
          )
        : undefined;
    parts.outputs[name] = copy.outputs;
    all.set(name, client ? { ...copy.outputs, client } : copy.outputs);
  });
}

/** Replaces the shared outputs of isolated bindings with private copies. */
export function fork(parts: ForkParts, resources: readonly string[]) {
  return Effect.gen(function* () {
    if (!resources.length) return;
    const copies = yield* Scope.fork(parts.lifetime.scope, 'parallel');
    for (const name of resources) {
      const resource = parts.resources[name];
      if (resource) yield* forkOne(parts, name, resource, copies);
    }
  });
}
