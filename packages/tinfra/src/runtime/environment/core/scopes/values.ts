import { Effect } from 'effect';
import { TinfraError } from '../../../errors';
import { attempt, disposeOf, own, SessionError } from '../lifetime';
import { rank } from '../state';
import type { ValueEntry } from '../state';
import { assemble } from './open';
import type { Parts, Values } from './open';
import type { Lifetime } from '../lifetime';

export function build(name: string, entry: ValueEntry, all: Values, lifetime: Lifetime) {
  return Effect.gen(function* () {
    const needs: Record<string, unknown> = {};
    for (const need of entry.needs) {
      if (!all.has(need))
        return yield* Effect.fail(
          new SessionError({
            cause: new TinfraError(
              'scope_violation',
              `Binding "${name}" needs "${need}", which is not open in this scope or an enclosing one`,
            ),
          }),
        );
      needs[need] = all.get(need);
    }
    const value = yield* own(
      lifetime,
      attempt(async () => entry.build(Object.freeze(needs))),
      (owned) => (entry.dispose ?? disposeOf)(owned),
      { what: `Value "${name}"` },
    );
    all.set(name, value);
    return undefined;
  });
}

export function fill(parts: Parts, values: readonly string[]) {
  return Effect.gen(function* () {
    for (const name of values) {
      const entry = parts.state.entries.get(name);
      if (entry?.kind === 'value' && rank[entry.scope] === rank[parts.kind])
        yield* build(name, entry, parts.all, parts.lifetime);
    }
    return assemble(parts);
  });
}
