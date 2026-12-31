import { Effect, Exit, Scope } from 'effect';
import { TinfraError } from '../../../errors';
import { scopedResources } from '../hosting';
import { closeLifetime, run } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { closure, rank } from '../state';
import type { Open, Values } from './open';
import { fill } from './values';

import { enterResources } from './scoped-resources';
function checkChild(parent: Open, kind: 'suite' | 'test', names: readonly string[]) {
  if (rank[kind] <= rank[parent.kind])
    throw new TinfraError(
      'scope_violation',
      `A ${kind} scope cannot be opened inside a ${parent.kind} scope`,
    );
  const needed = closure(parent.state, names);
  for (const name of needed.resources)
    if (!Object.hasOwn(parent.plan.resources, name))
      throw new TinfraError(
        'missing_resource',
        `Resource "${name}" was not acquired by the session scope; add it to its names`,
      );
  for (const name of needed.values) {
    const entry = parent.state.entries.get(name);
    if (entry?.kind === 'value' && rank[entry.scope] < rank[kind] && !parent.all.has(name))
      throw new TinfraError(
        'scope_violation',
        `Binding "${name}" (${entry.scope}) was not opened by an enclosing scope; add it to its names`,
      );
  }
  return needed;
}

/** A suite or test scope inside `parent`: builds only the values of its own kind. */
export async function openChild(
  parent: Open,
  kind: 'suite' | 'test',
  names: readonly string[],
  signal?: AbortSignal,
): Promise<Open> {
  const needed = checkChild(parent, kind, names);
  return run(
    Effect.gen(function* () {
      const lifetime: Lifetime = { scope: yield* Scope.make(), errors: [] };
      const all: Values = new Map(parent.all);
      const { plan } = parent;
      const outputs = { ...parent.outputs };
      const parts = { kind, state: parent.state, all, names, lifetime, parent, plan, outputs };
      const resources = scopedResources(plan, needed.resources);
      return yield* Effect.gen(function* () {
        yield* enterResources(
          { ...parts, resources: plan.resources },
          { ...resources, clients: needed.resources },
        );
        return yield* fill(parts, needed.values);
      }).pipe(
        Effect.onExit((exit) =>
          Exit.isFailure(exit)
            ? Effect.asVoid(Effect.result(closeLifetime(lifetime)))
            : Effect.void,
        ),
      );
    }),
    signal,
  );
}
