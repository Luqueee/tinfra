import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { Effect } from 'effect';
import { ComposeError, validateTopology } from '../topology';
import type { ComposeDiagnostic, ComposeFile, Topology } from '../topology';
import { interpolate } from './interpolate';
import { merge, parseSource, yaml } from './merge';

/** A Compose path or an inline fragment. */
export type ComposeInput =
  | string
  | { readonly services?: Record<string, unknown>; readonly [k: `x-${string}`]: unknown };

/** Source resolution and interpolation settings. */
export interface SourceOptions {
  /** Directory for relative input paths. */
  readonly cwd?: string;
  /** Explicit variables, taking precedence over the project .env file. */
  readonly env?: Readonly<Record<string, string>>;
}

function load(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new ComposeError([
      { path: [path], message: error instanceof Error ? error.message : String(error) },
    ]);
  }
}

function projectEnv(path: string): Record<string, string> {
  try {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(parseEnv(readFileSync(path, 'utf8')))) {
      if (value !== undefined) env[key] = value;
    }
    return env;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {};
    throw new ComposeError([
      { path: [path], message: error instanceof Error ? error.message : String(error) },
    ]);
  }
}

function read(inputs: readonly ComposeInput[], options: SourceOptions): Topology {
  const cwd = resolve(options.cwd ?? process.cwd());
  const first = inputs.find((input) => typeof input === 'string');
  const env = {
    ...projectEnv(resolve(first === undefined ? cwd : dirname(resolve(cwd, first)), '.env')),
    ...options.env,
  };
  const files: ComposeFile[] = inputs.map((input, index) =>
    typeof input === 'string'
      ? { name: resolve(cwd, input), text: load(resolve(cwd, input)) }
      : { name: `inline-${index + 1}.yaml`, text: yaml().stringify(input) },
  );
  const diagnostics: ComposeDiagnostic[] = [];
  let merged: unknown = {};
  for (const file of files)
    merged = merge(
      merged,
      interpolate(parseSource(file.text, file.name), env, diagnostics, file.name),
    );
  try {
    const topology = validateTopology(files, merged, env);
    if (diagnostics.length) throw new ComposeError(diagnostics);
    return topology;
  } catch (error) {
    if (error instanceof ComposeError && diagnostics.length && error.issues !== diagnostics)
      throw new ComposeError([...diagnostics, ...error.issues]);
    throw error;
  }
}

/**
 * Reads and validates Compose files synchronously without starting infrastructure.
 * @param inputs - Paths and inline Compose fragments in merge order.
 * @param options - Source resolution and interpolation options.
 * @returns The merged topology.
 * @throws ComposeError when reading, interpolation or validation fails.
 */
export function readTopology(
  inputs: readonly ComposeInput[],
  options: SourceOptions = {},
): Topology {
  const result = Effect.runSync(
    Effect.sync(() => {
      try {
        return { value: read(inputs, options) };
      } catch (error) {
        return { error };
      }
    }),
  );
  if ('error' in result) throw result.error;
  return result.value;
}
