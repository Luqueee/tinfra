import { TinfraError } from '../../errors';
import { dependencyTarget, isDuration, maxTimerMs, refTarget, refsOf } from '../../resources';
import type { Environment, Resource } from '../../resources';
import { CycleError } from './errors';

function checkIsolated(environment: Environment): void {
  for (const [id, resource] of Object.entries(environment)) {
    if (resource.isolate === undefined) continue;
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
}

/** Refuses a startup bound no timer can hold, and the name it had before. */
function checkStartup(environment: Environment): void {
  for (const [id, resource] of Object.entries(environment)) {
    if (Reflect.get(resource, 'timeoutMs') !== undefined)
      throw new TinfraError(
        'invalid_options',
        `Resource "${id}" declares \`timeoutMs\`, which is now \`startupTimeoutMs\``,
      );
    const { startupTimeoutMs } = resource;
    if (startupTimeoutMs !== undefined && !isDuration(startupTimeoutMs))
      throw new TinfraError(
        'invalid_options',
        `Resource "${id}": startupTimeoutMs must be a whole number of milliseconds from 1 to ${maxTimerMs}`,
      );
  }
}

type Context = {
  readonly environment: Environment;
  readonly ids: ReadonlyMap<object, string>;
};

function checkShared(id: string, verb: string, target: string, environment: Environment): void {
  const dependency = environment[target];
  if (dependency?.isolate !== undefined)
    throw new TinfraError(
      'isolation_unsupported',
      `Resource "${id}" ${verb} "${target}", which is isolated per ${dependency.isolate}: a running resource would keep using the shared one while the test uses its private copy`,
    );
}

function referenced(id: string, resource: Resource, { environment, ids }: Context): string[] {
  const targets: string[] = [];
  for (const [name, value] of Object.entries(resource.inputs)) {
    for (const input of refsOf(value)) {
      const target = refTarget(input, ids, environment);
      if (target === undefined)
        throw new Error(
          `${id}.inputs.${name} references output "${input.output}" of ${'binding' in input ? `binding "${input.binding}"` : `a "${input.resource.kind}" resource`} that is not in the environment`,
        );
      if (!environment[target]?.provider.outputs.includes(input.output))
        throw new Error(`Resource ${id} references unknown output ${target}.${input.output}`);
      checkShared(id, 'uses', target, environment);
      targets.push(target);
    }
  }
  return targets;
}

function awaited(id: string, resource: Resource, { environment, ids }: Context): string[] {
  return (resource.dependsOn ?? []).map((dependency) => {
    const target = dependencyTarget(dependency, ids, environment);
    if (target === undefined || !environment[target])
      throw new Error(`${id}.dependsOn names a resource that is not in the environment`);
    checkShared(id, 'waits for', target, environment);
    return target;
  });
}

function dependencies(environment: Environment): Map<string, string[]> {
  checkIsolated(environment);
  checkStartup(environment);
  const context: Context = {
    environment,
    ids: new Map<object, string>(Object.entries(environment).map(([id, item]) => [item, id])),
  };
  return new Map(
    Object.entries(environment).map(([id, resource]) => [
      id,
      [...referenced(id, resource, context), ...awaited(id, resource, context)],
    ]),
  );
}

function checkCycles(deps: Map<string, string[]>): void {
  const visited = new Set<string>();
  const path: string[] = [];
  function visit(id: string): void {
    const start = path.indexOf(id);
    if (start !== -1) throw new CycleError([...path.slice(start), id]);
    if (visited.has(id)) return;
    path.push(id);
    for (const dep of deps.get(id) ?? []) visit(dep);
    path.pop();
    visited.add(id);
  }
  for (const id of deps.keys()) visit(id);
}

/** The levels `plan` returns, and what every resource depends on. */
export interface Graph {
  readonly levels: readonly (readonly string[])[];
  readonly dependencies: ReadonlyMap<string, readonly string[]>;
}

export function planGraph(environment: Environment): Graph {
  const deps = dependencies(environment);
  checkCycles(deps);
  const complete = new Set<string>();
  const levels: string[][] = [];
  while (complete.size < deps.size) {
    const level = [...deps]
      .filter(([id, refs]) => !complete.has(id) && refs.every((ref) => complete.has(ref)))
      .map(([id]) => id);
    levels.push(level);
    for (const id of level) complete.add(id);
  }
  return { levels, dependencies: deps };
}

/**
 * Orders an environment into levels that can start in parallel.
 *
 * Nothing is started: use it to validate an environment, or to see what would start and when.
 *
 * @param environment - Resources by name.
 * @returns Levels of resource names; every resource appears after the ones it references, and
 * declaration order is kept inside a level.
 * @throws {@link CycleError} if resources reference each other in a loop.
 * @throws If a reference points at a resource, binding or output that does not exist; the
 * message names the referrer, the input and the output.
 * @example
 * ```ts
 * plan({ db, api }); // [['db'], ['api']]
 * ```
 */
export function plan(environment: Environment): readonly (readonly string[])[] {
  return planGraph(environment).levels;
}
