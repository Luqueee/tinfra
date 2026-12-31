import { TinfraError } from '../../../errors';
import { refsOf, repointDependencies } from '../../../resources';
import { checkMigrations, planGraph, select } from '../../../execution/graph';
import type { Environment, IsolationScope, Resource } from '../../../resources';
import { repoint } from '../state';

export interface ScopedPlan {
  readonly resources: Environment;
  readonly shared: readonly string[];
  readonly deferred: ReadonlyMap<string, IsolationScope>;
  /** The resources each one needs. */
  readonly dependencies: ReadonlyMap<string, readonly string[]>;
}

function checkFresh(id: string, resource: Resource): void {
  if (resource.fresh === undefined) return;
  const why =
    resource.provider.ownership === 'borrowed'
      ? 'it is borrowed and Tinfra must not start a new one'
      : resource.isolate !== undefined
        ? 'it is also isolated: choose one'
        : undefined;
  if (why)
    throw new TinfraError('isolation_unsupported', `Resource "${id}" cannot be fresh: ${why}`);
}

function checkIsolation(id: string, resource: Resource): void {
  checkFresh(id, resource);
  if (resource.isolate === undefined) return;
  const why = !resource.isolation
    ? 'this kind of resource cannot isolate itself'
    : resource.provider.ownership === 'borrowed'
      ? 'it is borrowed and Tinfra must not create anything on it'
      : resource.keep && !resource.isolation.keeps
        ? 'its copies cannot be kept'
        : undefined;
  if (why)
    throw new TinfraError('isolation_unsupported', `Resource "${id}" cannot be isolated: ${why}`);
}

function dependencyScope(
  resource: Resource,
  scopes: ReadonlyMap<string, IsolationScope>,
): IsolationScope | undefined {
  let scope: IsolationScope | undefined;
  const bindings = [
    ...Object.values(resource.inputs)
      .flatMap(refsOf)
      .flatMap((input) => ('binding' in input ? [input.binding] : [])),
    ...(resource.dependsOn ?? []).flatMap((item) => ('binding' in item ? [item.binding] : [])),
  ];
  for (const binding of bindings) {
    const dependency = scopes.get(binding);
    if (dependency === 'test') return 'test';
    if (dependency === 'suite') scope = 'suite';
  }
  return scope;
}

function checkScoped(id: string, resource: Resource, scope: IsolationScope): void {
  const reason =
    resource.isolate !== undefined
      ? 'its isolation template must be shared'
      : resource.provider.ownership === 'borrowed'
        ? 'it is borrowed and cannot be restarted'
        : undefined;
  if (reason)
    throw new TinfraError(
      'isolation_unsupported',
      `Resource "${id}" cannot depend on a resource scoped per ${scope}: ${reason}`,
    );
}

function checkExpect(id: string, resource: Resource, scope: IsolationScope | undefined): void {
  const timeoutMs = resource.expect?.timeoutMs;
  // Past 2^31 - 1 ms a Node timer fires at once, so a larger deadline would fail every check.
  if (
    timeoutMs !== undefined &&
    !(Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 2_147_483_647)
  )
    throw new TinfraError(
      'invalid_binding',
      `Binding "${id}": expect.timeoutMs must be a positive integer number of milliseconds up to 2147483647, got ${String(timeoutMs)}`,
    );
  if (resource.expect !== undefined && scope !== undefined)
    throw new TinfraError(
      'isolation_unsupported',
      `Resource "${id}" cannot expect to be used: it changes per ${scope}, and the check runs once per session`,
    );
}

function deferredResources(
  resources: Environment,
  levels: readonly (readonly string[])[],
): ReadonlyMap<string, IsolationScope> {
  const scopes = new Map<string, IsolationScope>();
  const deferred = new Map<string, IsolationScope>();
  for (const id of levels.flat()) {
    const resource = resources[id];
    if (!resource) throw new Error(`Planned resource "${id}" is missing`);
    const dependency = dependencyScope(resource, scopes);
    const scope =
      dependency === 'test' || resource.fresh === 'test' ? 'test' : (dependency ?? resource.fresh);
    if (scope !== undefined) {
      checkScoped(id, resource, scope);
      deferred.set(id, scope);
    }
    const effective = resource.isolate === 'test' ? 'test' : (scope ?? resource.isolate);
    checkExpect(id, resource, effective);
    if (effective !== undefined) scopes.set(id, effective);
  }
  return deferred;
}

export function scopedPlan(environment: Environment, roots: readonly string[]): ScopedPlan {
  const selected = select(environment, roots);
  const ids = new Map<object, string>(
    Object.entries(environment).map(([id, resource]) => [resource, id]),
  );
  const resources: Environment = Object.fromEntries(
    Object.entries(selected).map(([id, resource]) => [
      id,
      {
        ...resource,
        inputs: repoint(resource.inputs, ids),
        ...(resource.dependsOn ? { dependsOn: repointDependencies(resource.dependsOn, ids) } : {}),
      },
    ]),
  );
  const validation: Environment = Object.fromEntries(
    Object.entries(resources).map(([id, resource]) => {
      checkIsolation(id, resource);
      const { isolate: _isolate, ...shared } = resource;
      return [id, shared];
    }),
  );
  const { levels, dependencies } = planGraph(validation);
  checkMigrations(resources, dependencies);
  const deferred = deferredResources(resources, levels);
  const shared = Object.keys(resources).filter((id) => !deferred.has(id));
  return { resources, shared, deferred, dependencies };
}

export function scopedResources(
  scoped: ScopedPlan,
  roots: readonly string[],
): {
  readonly forks: readonly string[];
  readonly deferred: ReadonlyMap<string, IsolationScope>;
} {
  const selected = select(scoped.resources, roots);
  const forks = Object.entries(selected)
    .filter(([, resource]) => resource.isolate !== undefined)
    .map(([id]) => id);
  const deferred = new Map([...scoped.deferred].filter(([id]) => Object.hasOwn(selected, id)));
  return { forks, deferred };
}
