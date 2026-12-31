import { TinfraError } from '../../../errors';
import type { Importer, Plugin } from '../../../resources';
import { isResource } from './environment';
import { clientOf } from '../../clients';
import type { ClientOptions } from '../../clients';
import type { ScopeKind, ValueOptions } from '../../types';
import { rank } from './entries';
import type { Entry, State } from './entries';
import { checkSource, settings } from './settings';
import type { Settings } from './settings';

export function invoke(fn: unknown, argument: unknown): unknown {
  if (typeof fn !== 'function') throw new TypeError('Expected a function');
  const result: unknown = Reflect.apply(fn, undefined, [argument]);
  return result;
}

export function fromDefinition(definition: unknown, options?: ClientOptions & Settings): Entry {
  checkSource(options);
  const client = clientOf(options);
  const build =
    typeof definition === 'function'
      ? (handles: unknown) => invoke(definition, handles)
      : () => definition;
  return {
    kind: 'resource',
    build,
    ...(isResource(definition) ? { directResource: definition } : {}),
    ...(client ? { client } : {}),
    ...(options?.clientScope ? { clientScope: options.clientScope } : {}),
    ...settings(options),
  };
}

export function declareValue(
  state: State,
  name: string,
  factory: unknown,
  options: ValueOptions<ScopeKind, readonly string[]>,
): State {
  const needs = options.needs ?? [];
  check(state, name, options.scope, needs);
  if (typeof factory !== 'function')
    throw new TinfraError('invalid_binding', `Value binding "${name}" needs a factory function`);
  const entries = new Map(state.entries);
  entries.set(name, {
    kind: 'value',
    scope: options.scope,
    needs,
    build: (values) => invoke(factory, values),
    ...(options.dispose === undefined ? {} : { dispose: options.dispose }),
  });
  return { ...state, entries };
}

/** A binding cannot need a resource that changes per scope for something that lives longer. */
function checkPerScope(name: string, scope: ScopeKind, need: string, entry: Entry): void {
  if (entry.kind !== 'resource') return;
  const per = entry.isolate ?? entry.fresh;
  if (per && rank[per] > rank[scope])
    throw new TinfraError(
      'scope_violation',
      `Binding "${name}" (${scope}) cannot need "${need}": it is ${entry.isolate ? 'isolated' : 'fresh'} per ${per}, so it changes ${per === 'test' ? 'for every test' : 'for every test file'}`,
    );
}

export function check(
  state: State,
  name: string,
  scope: ScopeKind,
  needs: readonly string[],
): void {
  if (state.entries.has(name))
    throw new TinfraError(
      'name_taken',
      `Binding "${name}" already exists in this scope; redefine it with with()`,
    );
  for (const need of needs) {
    const entry = state.entries.get(need);
    if (!entry)
      throw new TinfraError(
        'unknown_binding',
        `Binding "${name}" needs "${need}", which is not bound before it`,
      );
    checkPerScope(name, scope, need, entry);
    if (entry.kind === 'value' && rank[entry.scope] > rank[scope])
      throw new TinfraError(
        'scope_violation',
        `Binding "${name}" (${scope}) cannot need "${need}" (${entry.scope}): it lives shorter`,
      );
  }
}

/**
 * Registers a container plugin, or binds every resource of an importer under its own name; a
 * capability or a name that is already registered is an error.
 */
export function withSource(state: State, source: Plugin | Importer): State {
  if (!('resources' in source)) {
    const { capabilities } = state;
    if (Object.hasOwn(capabilities, source.capability))
      throw new TinfraError(
        'capability_registered',
        `Capability "${source.capability}" is already registered in this scope`,
      );
    return { ...state, capabilities: { ...capabilities, [source.capability]: source } };
  }
  const importer = source;
  const entries = new Map(state.entries);
  for (const [name, resource] of Object.entries(importer.resources)) {
    if (entries.has(name))
      throw new TinfraError('name_taken', `Cannot import "${name}": it is already bound`);
    entries.set(name, { kind: 'resource', build: () => resource, directResource: resource });
  }
  return {
    ...state,
    entries,
    ...(importer.generator === undefined
      ? {}
      : { generators: [...state.generators, importer.generator] }),
  };
}
