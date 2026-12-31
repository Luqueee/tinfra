import { resolve } from 'node:path';
import { outline } from '../components';
import type { ComponentOutline } from '../components';
import { preparationOf, withCapabilities } from '../resources';
import type { ComponentResource, ComponentResourceConfig, ComponentResourceOptions } from './model';
import { componentProvider } from './provider';

type Options = ComponentResourceOptions<string>;

function invalid(name: string, field: string, why: string): Error {
  return new Error(`Component resource "${name}": ${field}: ${why}`);
}

function checkNames({ name }: Options, field: string, names: readonly string[]) {
  const seen = new Set<string>();
  for (const item of names) {
    if (item === '') throw invalid(name, field, 'a name is empty');
    if (item.startsWith('tinfra.'))
      throw invalid(name, field, `"${item}" is reserved by Tinfra (the "tinfra." prefix)`);
    if (seen.has(item)) throw invalid(name, field, `"${item}" is listed twice`);
    seen.add(item);
  }
}

/** Readiness by connection and every driver talk to the `url` output. */
function needsUrl(options: Options): boolean {
  const { ready, relationalDriver, keyValueDriver, documentDriver, isolation } = options;
  return (
    ready?.type !== 'probe' ||
    Boolean(relationalDriver ?? keyValueDriver ?? documentDriver ?? isolation)
  );
}

function entryOf({ name, component, entry }: Options): string {
  let found: ComponentOutline;
  try {
    found = outline(component);
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Component resource "${name}": component: ${why}`, { cause });
  }
  const chosen = entry ?? found.entry;
  if (chosen === undefined)
    throw invalid(name, 'entry', 'the component has no entry; give one of its files');
  if (!found.files.includes(chosen))
    throw invalid(name, 'entry', `"${chosen}" is not a file in the manifest`);
  return chosen;
}

/**
 * Declares a resource that runs a service from a component of the shared cache, as a local process.
 * Nothing is fetched, imported or started until a session acquires it.
 *
 * Component code is trusted code that runs with your user's privileges; it is not sandboxed, and
 * verification only proves the files match the declaration.
 *
 * @typeParam Output - Names of the outputs.
 * @param options - The component, its entry and outputs, readiness and database drivers.
 * @returns The resource; bind it like any other.
 * @throws When the declaration is invalid: the message names the resource and the field.
 * @example
 * ```ts
 * const queue = defineComponentResource({ name: 'queue', component, outputs: ['url'] });
 * tinfra.bind('queue', queue, { fresh: 'test' });
 * ```
 */
export function defineComponentResource<const Output extends string>(
  options: ComponentResourceOptions<Output>,
): ComponentResource<Output> {
  const { name, component, outputs, inputs = {}, ready = { type: 'tcp' }, timeoutMs } = options;
  checkNames(options, 'outputs', outputs);
  checkNames(options, 'inputs', Object.keys(inputs));
  if (needsUrl(options) && !outputs.some((output) => output === 'url'))
    throw invalid(
      name,
      'outputs',
      'an output "url" is needed for tcp or http readiness and drivers',
    );
  const config: ComponentResourceConfig = Object.freeze({
    name,
    component,
    entry: entryOf(options),
    ready,
    cwd: resolve(options.cwd ?? '.'),
  });
  const resource: ComponentResource<Output> = {
    kind: 'component',
    provider: componentProvider(outputs),
    config,
    inputs,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
  return withCapabilities(resource, options, preparationOf(options));
}
