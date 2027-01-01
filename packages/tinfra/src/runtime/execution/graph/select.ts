import { dependencyTarget, refTarget, refsOf } from '../../resources';
import type { Environment, Resource } from '../../resources';

/**
 * The part of an environment needed by some resources: those, plus everything they reference.
 *
 * @param environment - Resources by name.
 * @param names - The resources to keep.
 * @returns A new environment in declaration order, ready for `plan`.
 * @throws If a name, or a binding referenced along the way, is not in the environment.
 */
export function select(environment: Environment, names: readonly string[]): Environment {
  const ids = new Map<object, string>(
    Object.entries(environment).map(([id, resource]) => [resource, id]),
  );
  const wanted = new Set<string>();
  const targets = (resource: Resource): string[] =>
    [
      ...Object.values(resource.inputs)
        .flatMap(refsOf)
        .map((input) =>
          'binding' in input
            ? (refTarget(input, ids, environment) ?? input.binding)
            : refTarget(input, ids, environment),
        ),
      ...(resource.dependsOn ?? []).map((dependency) =>
        'binding' in dependency
          ? (dependencyTarget(dependency, ids, environment) ?? dependency.binding)
          : dependencyTarget(dependency, ids, environment),
      ),
    ].filter((target): target is string => target !== undefined);
  const visit = (id: string, from?: string): void => {
    const resource = environment[id];
    if (!resource || !Object.hasOwn(environment, id))
      throw new Error(from ? `${from} references unknown binding ${id}` : `Unknown binding ${id}`);
    if (wanted.has(id)) return;
    wanted.add(id);
    for (const target of targets(resource)) visit(target, id);
  };
  for (const name of names) visit(name);
  return Object.fromEntries(Object.entries(environment).filter(([id]) => wanted.has(id)));
}
