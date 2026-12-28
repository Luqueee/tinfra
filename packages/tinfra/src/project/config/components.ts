import { resolve } from 'node:path';
import { ComponentError } from '../../infrastructure/components';
import type { Component } from '../../infrastructure/components';
import { loadDefaultExport } from './file';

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
