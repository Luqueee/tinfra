import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ComponentError } from '../../infrastructure/components';
import type { Component } from '../../infrastructure/components';
import { componentOf } from '../../infrastructure/service-resources';
import { selectedResources } from '../../runtime/environment';
import type { Bindings, Tinfra } from '../../runtime/environment';
import { loadDefaultExport } from './file';

export interface ProjectComponentsOptions {
  /** Project directory; defaults to the working directory. */
  readonly cwd?: string;
  /** Bindings whose components, with those of their dependencies, are wanted; all by default. */
  readonly bindings?: readonly string[];
  readonly signal?: AbortSignal;
}

interface Bound {
  readonly binding: string;
  readonly component: Component;
  /** Where the resource reads `components.lock`. */
  readonly cwd: string;
}

const sameComponent = (a: Bound, b: Bound) =>
  a.component.id === b.component.id &&
  isDeepStrictEqual(a.component.manifest, b.component.manifest);

function conflict(reason: string, component: string): ComponentError {
  return new ComponentError('declaration-invalid', reason, { component });
}

/** One `cache.pull` reads one `components.lock`: in the project, or where this process runs. */
function checkLocks(found: readonly Bound[], cwd: string) {
  // A declaration is pinned by `components.lock` under its id; a packed descriptor needs no lock.
  const declarations = found.filter(({ component }) => !('archive' in component.manifest));
  const [first] = declarations;
  if (first === undefined) return;
  const directory = resolve(first.cwd);
  if (directory !== cwd && directory !== process.cwd())
    throw conflict(
      `Binding "${first.binding}" reads components.lock in ${directory}, not in ${cwd}; pull it with cache.pull({ cwd, components }) from there`,
      first.component.id,
    );
  for (const other of declarations) {
    if (resolve(other.cwd) !== directory)
      throw conflict(
        `Bindings "${first.binding}" and "${other.binding}" read different components.lock files; pull them separately`,
        other.component.id,
      );
    const clash = declarations.find(
      (item) => item.component.id === other.component.id && !sameComponent(item, other),
    );
    if (clash)
      throw conflict(
        `Bindings "${other.binding}" and "${clash.binding}" use different components with the id "${other.component.id}"; give one another id`,
        other.component.id,
      );
  }
}

/** The components of the selected bindings and their dependencies, each once; starts nothing. */
export function boundComponents(
  tinfra: Tinfra<Bindings>,
  bindings: readonly string[] | undefined,
  cwd: string,
): readonly Component[] {
  const found = Object.entries(selectedResources(tinfra, bindings)).flatMap(
    ([binding, resource]) => {
      const bound = componentOf(resource);
      return bound === undefined ? [] : [{ ...bound, binding }];
    },
  );
  checkLocks(found, cwd);
  return found
    .filter((item, index) => found.findIndex((other) => sameComponent(item, other)) === index)
    .map(({ component }) => component);
}

export interface LoadComponentsOptions {
  /** Directory `file` is relative to; defaults to the working directory. */
  readonly cwd?: string;
  /** File whose default export is one component or an object of components. It is executed. */
  readonly file: string;
  readonly signal?: AbortSignal;
}

const hasFetch = (source: unknown) =>
  typeof source === 'object' &&
  source !== null &&
  'fetch' in source &&
  typeof source.fetch === 'function';

function isComponent(value: unknown): value is Component {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, 'id')) return false;
  return (
    'source' in value &&
    hasFetch(value.source) &&
    'manifest' in value &&
    typeof value.manifest === 'object'
  );
}

function invalid(file: string, reason: string, cause?: unknown): ComponentError {
  return new ComponentError(
    'declaration-invalid',
    `Cannot load components from "${file}": ${reason}`,
    { file, cause },
  );
}

/** The components a file exports by default: one, or the values of an object. */
export async function loadComponents(
  options: LoadComponentsOptions,
): Promise<readonly Component[]> {
  const { file, signal } = options;
  const cwd = resolve(options.cwd ?? '.');
  signal?.throwIfAborted();
  const exported = await loadDefaultExport(resolve(cwd, file), cwd).catch((cause: unknown) => {
    throw invalid(
      file,
      'it failed to run. A project without `"type": "module"` needs the .mts or .mjs extension.',
      cause,
    );
  });
  signal?.throwIfAborted();
  if (isComponent(exported)) return [exported];
  const values: unknown[] =
    typeof exported === 'object' && exported !== null ? Object.values(exported) : [];
  if (values.length === 0 || !values.every(isComponent))
    throw invalid(
      file,
      '`export default` one component or an object of components; named exports and arrays are not supported.',
    );
  return values;
}
