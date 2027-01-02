import { TinfraError } from '../../../errors';
import type { Importer, Plugin } from '../../../resources';
import { isResource } from './environment';
import { boundClients } from '../../clients';
import type { ClientOptions } from '../../clients';
import type { ScopeKind, ValueOptions } from '../../types';
import { rank } from './entries';
import type { Entry, ResourceEntry, State } from './entries';
import { checkRenamed, checkSource, settings } from './settings';
import type { Settings } from './settings';

export function invoke(fn: unknown, argument: unknown): unknown {
  if (typeof fn !== 'function') throw new TypeError('Expected a function');
  const result: unknown = Reflect.apply(fn, undefined, [argument]);
  return result;
}

export function fromDefinition(
  definition: unknown,
  options?: ClientOptions & Settings & Pick<ResourceEntry, 'allow'>,
): ResourceEntry {
  checkRenamed(options);
  checkSource(options);
  const clients = boundClients(options);
  const build =
    typeof definition === 'function'
      ? (handles: unknown) => invoke(definition, handles)
      : () => definition;
  return {
    kind: 'resource',
    build,
    ...(isResource(definition) ? { directResource: definition } : {}),
    ...(clients.length ? { clients } : {}),
    ...(options?.clientScope ? { clientScope: options.clientScope } : {}),
    ...(options?.allow ? { allow: options.allow } : {}),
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
  // A factory's resource is only known at planning, which checks the same.
  const local = entry.directResource?.provider.local ? 'test' : undefined;
  const per = entry.isolate ?? entry.fresh ?? local;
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

/** The capability `plugin` registers. Plain JavaScript can pass anything, such as an importer. */
export function capabilityOf(plugin: Partial<Plugin> | null | undefined): Plugin['capability'] {
  const capability = plugin?.capability;
  if (typeof capability !== 'string')
    throw new TinfraError(
      'invalid_binding',
      'A plugin names its capability; add what an importer describes with include()',
    );
  return capability;
}

/** Registers a capability plugin; a capability that is already registered is an error. */
export function withPlugin(state: State, plugin: Plugin): State {
  const capability = capabilityOf(plugin);
  const { capabilities } = state;
  if (Object.hasOwn(capabilities, capability))
    throw new TinfraError(
      'capability_registered',
      `Capability "${capability}" is already registered in this scope`,
    );
  return { ...state, capabilities: { ...capabilities, [capability]: plugin } };
}

/** Binds every resource of an importer under its own name; a name already bound is an error. */
export function withImporter(state: State, importer: Importer): State {
  if (typeof importer.resources !== 'object' || !importer.resources)
    throw new TinfraError(
      'invalid_binding',
      'include() takes an importer, or a prefix and a project',
    );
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
