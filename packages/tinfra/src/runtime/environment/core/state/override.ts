import { TinfraError } from '../../../errors';
import type { Plugin } from '../../../resources';
import { capabilityOf, fromDefinition, invoke } from './declare';
import { isResource } from './environment';
import type { ResourceEntry, State } from './entries';
import { keepClient } from './settings';

/**
 * Types and values were written against what a binding yields, so a redefinition is local exactly
 * when the original is. Only the two declarations are built: nothing of the original is acquired.
 */
function sameKind(
  name: string,
  original: ResourceEntry['build'],
  replacement: ResourceEntry['build'],
): ResourceEntry['build'] {
  return (handles) => {
    const built = replacement(handles);
    const before = original(handles);
    if (isResource(before) && isResource(built) && !before.provider.local !== !built.provider.local)
      throw new TinfraError(
        'invalid_binding',
        `Cannot redefine "${name}": ${before.provider.local ? 'it is local, so its replacement has to be' : 'it is not local, so its replacement cannot be'}`,
      );
    return built;
  };
}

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
      const next = fromDefinition(definition);
      const build = sameKind(name, entry.build, next.build);
      entries.set(name, { ...next, ...keepClient(entry), build });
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
  for (const plugin of plugins) Object.assign(capabilities, { [capabilityOf(plugin)]: plugin });
  return { ...state, entries, capabilities };
}
