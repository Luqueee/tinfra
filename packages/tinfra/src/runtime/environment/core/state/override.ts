import { TinfraError } from '../../../resources';
import type { Plugin } from '../../../resources';
import { fromDefinition, invoke } from './declare';
import { isResource } from './environment';
import type { State } from './entries';
import { keepClient } from './settings';

/** Redefines bound names (and registers `plugins`) on a copy of `state`; see `Tinfra.with`. */
export function override(
  state: State,
  overrides: Readonly<Record<string, unknown>>,
  plugins: readonly Plugin[] = [],
): State {
  const entries = new Map(state.entries);
  for (const [name, definition] of Object.entries(overrides)) {
    const entry = entries.get(name);
    if (!entry)
      throw new TinfraError('unknown_binding', `Cannot redefine "${name}": it is not bound`);
    if (entry.kind === 'resource') {
      if (typeof definition !== 'function' && !isResource(definition))
        throw new TinfraError(
          'invalid_binding',
          `"${name}" is a resource: redefine it with a resource or a factory`,
        );
      entries.set(name, { ...fromDefinition(definition), ...keepClient(entry) });
    } else {
      if (typeof definition !== 'function')
        throw new TinfraError(
          'invalid_binding',
          `"${name}" is a value: redefine it with a factory`,
        );
      // The new factory brings its own cleanup: the old `dispose` was written for the old value.
      entries.set(name, {
        kind: 'value',
        scope: entry.scope,
        needs: entry.needs,
        build: (v: Readonly<Record<string, unknown>>) => invoke(definition, v),
      });
    }
  }
  const capabilities = { ...state.capabilities };
  for (const plugin of plugins) Object.assign(capabilities, { [plugin.capability]: plugin });
  return { ...state, entries, capabilities };
}
