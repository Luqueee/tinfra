import { TinfraError } from '../../../errors';
import type { GeneratorCapability, Handle } from '../../../resources';
import type { BoundClient } from '../../clients';
import type { Entry, State } from './entries';
import { configuredOutput } from './settings';

/** The handles an included project's factory expects, from the ones of the including project. */
function inner(handles: Readonly<Record<string, Handle>>, prefix: string): Record<string, Handle> {
  const own = `${prefix}-`;
  return Object.fromEntries(
    Object.entries(handles)
      .filter(([name]) => name.startsWith(own))
      .map(([name, handle]) => [name.slice(own.length), handle]),
  );
}

function prefixed(generator: GeneratorCapability, prefix: string): GeneratorCapability {
  return {
    ...generator,
    id: `${prefix}:${generator.id}`,
    dependsOn: generator.dependsOn.map((id) => `${prefix}:${id}`),
  };
}

/**
 * The factory of an included binding. A generated contract is read from the output the run chose,
 * or else from the included project's. Files that live beside the included project, such as a web
 * model, are always read from `includedOutputRoot`, its own output.
 */
function rooted(create: BoundClient['create'], outputRoot: string): BoundClient['create'] {
  return (outputs, resource, context) => {
    const included = {
      ...context,
      outputRoot: context.outputProject === undefined ? outputRoot : context.outputRoot,
      includedOutputRoot: outputRoot,
    };
    return create(outputs, resource, included);
  };
}

function renamed(entry: Entry, prefix: string, outputRoot: string): Entry {
  const own = `${prefix}-`;
  if (entry.kind === 'resource') {
    const clients = entry.clients?.map((client) => ({
      ...client,
      create: rooted(client.create, outputRoot),
    }));
    return {
      ...entry,
      ...(clients ? { clients } : {}),
      ...(entry.directResource?.generator
        ? {
            directResource: {
              ...entry.directResource,
              generator: prefixed(entry.directResource.generator, prefix),
            },
          }
        : {}),
      build: (handles: Readonly<Record<string, Handle>>) => entry.build(inner(handles, prefix)),
    };
  }
  return {
    ...entry,
    needs: entry.needs.map((need) => `${own}${need}`),
    build: (values: Readonly<Record<string, unknown>>) =>
      entry.build(Object.fromEntries(entry.needs.map((need) => [need, values[`${own}${need}`]]))),
  };
}

/**
 * Adds every binding of `project` under `prefix-`, with the references between them pointing at the
 * prefixed names. A capability the project registers is kept unless this one has it already.
 */
export function include(state: State, prefix: string, project: State, owner: object): State {
  if (!/^[a-z][a-z0-9-]*$/.test(prefix))
    throw new TinfraError(
      'invalid_binding',
      `Prefix "${prefix}" must be lowercase letters, digits and hyphens, starting with a letter`,
    );
  const entries = new Map(state.entries);
  const outputRoot = configuredOutput(owner) ?? '.tinfra';
  for (const [name, entry] of project.entries) {
    const full = `${prefix}-${name}`;
    if (entries.has(full))
      throw new TinfraError(
        'name_taken',
        `Cannot include "${name}" of "${prefix}" as "${full}": a binding with that name already exists; use another prefix`,
      );
    entries.set(full, renamed(entry, prefix, outputRoot));
  }
  return {
    ...state,
    entries,
    capabilities: { ...project.capabilities, ...state.capabilities },
    generators: [
      ...state.generators,
      ...project.generators.map((generator) => prefixed(generator, prefix)),
    ],
  };
}
