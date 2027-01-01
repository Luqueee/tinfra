import { resolve } from 'node:path';
import { checkLeaf, checkTree } from '../../runtime/resources/providers';
import { outline } from '../components';
import type { ComponentOutline } from '../components';
import { preparationOf, withCapabilities } from '../resources';
import type {
  DatabaseSchema,
  DataOptions,
  DataResource,
  DocumentClient,
  DocumentDriver,
  DocumentSchemas,
  KeyValueClient,
  KeyValueConnection,
  KeyValueDriver,
  RelationalClient,
  RelationalDriver,
  SqlMember,
} from '../resources';
import type {
  ComponentReady,
  ComponentResource,
  ComponentResourceConfig,
  ComponentResourceOptions,
} from './model';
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

/** Refuses readiness a component cannot meet, before anything is fetched. */
function checkReady(name: string, ready: ComponentReady) {
  checkTree(ready, (leaf) => {
    if (!['tcp', 'http', 'probe'].includes(leaf.type))
      throw invalid(name, 'ready', 'a component is ready by "tcp", "http" or "probe"');
    checkLeaf(leaf);
  });
}

function connectsToUrl(ready: ComponentReady): boolean {
  if ('type' in ready) return ready.type !== 'probe';
  return (ready.all ?? ready.any).some(connectsToUrl);
}

/** Readiness by connection and every driver talk to the `url` output. */
function needsUrl(options: Options, ready: ComponentReady): boolean {
  const { relationalDriver, keyValueDriver, documentDriver, isolation } = options;
  return (
    connectsToUrl(ready) ||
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
export function defineComponentResource<
  const Output extends string,
  Driver extends RelationalDriver,
  const Schema extends DatabaseSchema,
>(
  options: ComponentResourceOptions<Output> & {
    readonly relationalDriver: Driver;
    readonly schema: Schema;
  },
): ComponentResource<Output> & DataResource<RelationalClient<Schema, Driver>>;
export function defineComponentResource<
  const Output extends string,
  Driver extends RelationalDriver,
>(
  options: ComponentResourceOptions<Output> & { readonly relationalDriver: Driver },
): ComponentResource<Output> & DataResource<SqlMember<Driver> & AsyncDisposable>;
export function defineComponentResource<
  const Output extends string,
  Driver extends DocumentDriver,
  const Collections extends DocumentSchemas | undefined = undefined,
>(
  options: ComponentResourceOptions<Output> & {
    readonly documentDriver: Driver;
    readonly database: string;
    readonly collections?: Collections;
  },
): ComponentResource<Output> & DataResource<DocumentClient<Collections, Driver>>;
export function defineComponentResource<
  const Output extends string,
  Connection extends KeyValueConnection,
>(
  options: ComponentResourceOptions<Output> & {
    readonly keyValueDriver: KeyValueDriver<Connection>;
  },
): ComponentResource<Output> & DataResource<KeyValueClient<Connection>>;
export function defineComponentResource<const Output extends string>(
  options: ComponentResourceOptions<Output>,
): ComponentResource<Output>;
export function defineComponentResource<const Output extends string>(
  options: ComponentResourceOptions<Output> & DataOptions,
): ComponentResource<Output> {
  const { name, component, outputs, inputs = {}, ready = { type: 'tcp' } } = options;
  const { startupTimeoutMs } = options;
  if ('timeoutMs' in options) throw invalid(name, 'timeoutMs', 'is now `startupTimeoutMs`');
  checkNames(options, 'outputs', outputs);
  checkNames(options, 'inputs', Object.keys(inputs));
  checkReady(name, ready);
  if (needsUrl(options, ready) && !outputs.some((output) => output === 'url'))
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
    ...(startupTimeoutMs === undefined ? {} : { startupTimeoutMs }),
  };
  return withCapabilities(resource, options, preparationOf(options), options);
}
