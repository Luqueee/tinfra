import { lstat, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { loadDefaultExport } from './file';
import type { LoadOptions } from './file';
import type { PortableHttpContract } from '../../protocols/contracts/http';
import type { SourceAdapter } from '../../sources/core';
import type { ArtifactInputs } from '../../artifacts';
import type { SourceContext } from '../../sources/core';
import { TinfraError } from '../../runtime/environment';
import type { Bindings, Tinfra } from '../../runtime/environment';
export type PlanAdapter = {
  readonly kind: string;
  /** Generator dependencies by stable identity, never inferred from the resource graph. */
  readonly dependsOn?: readonly string[];
  /** The planned file that exports `contract`; the binding then has `contracts/<name>.mjs`. */
  readonly module?: string;
  readonly plan: (
    source: unknown,
    context: SourceContext & { readonly name: string },
  ) => Promise<ArtifactInputs>;
};

export type Adapter = SourceAdapter<PortableHttpContract> | PlanAdapter;
export type AdapterRegistry = ReadonlyMap<string, Adapter>;

export function isPlanAdapter(value: Adapter): value is PlanAdapter {
  return 'plan' in value;
}
function hasGeneratorIdentity(value: object): boolean {
  return (
    'id' in value &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    'kind' in value &&
    typeof value.kind === 'string' &&
    value.kind.length > 0
  );
}

function hasGeneratorName(value: object): boolean {
  return (
    !('name' in value) ||
    value.name === undefined ||
    (typeof value.name === 'string' && value.name.length > 0)
  );
}

function hasGeneratorDependencies(value: object): boolean {
  return (
    'dependsOn' in value &&
    Array.isArray(value.dependsOn) &&
    value.dependsOn.every((id) => typeof id === 'string')
  );
}

export function isGeneratorCapability(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    hasGeneratorIdentity(value) &&
    hasGeneratorName(value) &&
    hasGeneratorDependencies(value) &&
    'plan' in value &&
    typeof value.plan === 'function'
  );
}

function hasGeneratorPaths(value: object): boolean {
  return (
    'outputs' in value &&
    Array.isArray(value.outputs) &&
    'stale' in value &&
    Array.isArray(value.stale)
  );
}

function hasGeneratorCollisionHint(value: object): boolean {
  return (
    !('collisionHint' in value) ||
    value.collisionHint === undefined ||
    typeof value.collisionHint === 'string'
  );
}

export function isGeneratorPlan(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    hasGeneratorPaths(value) &&
    'write' in value &&
    typeof value.write === 'function' &&
    hasGeneratorCollisionHint(value)
  );
}

function isConfiguredAdapter(value: unknown): value is Adapter {
  return (
    isAdapter(value) ||
    (typeof value === 'object' &&
      value !== null &&
      'kind' in value &&
      typeof value.kind === 'string' &&
      'plan' in value &&
      typeof value.plan === 'function')
  );
}
function isAdapter(value: unknown): value is SourceAdapter<PortableHttpContract> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    typeof value.kind === 'string' &&
    'version' in value &&
    typeof value.version === 'string' &&
    'discover' in value &&
    typeof value.discover === 'function' &&
    'fingerprint' in value &&
    typeof value.fingerprint === 'function'
  );
}

function configuredAdapters(value: unknown): {
  adapters: readonly Adapter[];
  output: string | undefined;
} {
  if (typeof value !== 'object' || value === null) return { adapters: [], output: undefined };
  const output = 'output' in value ? value.output : undefined;
  if (output !== undefined && typeof output !== 'string')
    throw new Error('Config output must be a project-relative directory path');
  const adapters = 'adapters' in value ? value.adapters : undefined;
  if (adapters === undefined) return { adapters: [], output };
  if (!Array.isArray(adapters) || !adapters.every(isConfiguredAdapter))
    throw new Error(
      'Config adapters must be an array of source adapters with kind, version, discover and fingerprint',
    );
  return { adapters, output };
}

function adapterRegistry(
  defaults: readonly Adapter[],
  adapters: readonly Adapter[],
): AdapterRegistry {
  const registry = new Map<string, Adapter>();
  for (const adapter of [...defaults, ...adapters]) {
    if (registry.has(adapter.kind))
      throw new Error(`Duplicate source adapter kind: ${adapter.kind}`);
    registry.set(adapter.kind, adapter);
  }
  return registry;
}

async function existingOutputDirectory(path: string, message: string): Promise<boolean> {
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink() || !info.isDirectory() || (await realpath(path)) !== path)
      throw new Error(message);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function validateOutputDirectory(
  cwd: string,
  directory: string,
  message: string,
): Promise<void> {
  const inside = relative(cwd, directory);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside))
    throw new Error('Output directory must be inside the project');
  let current = cwd;
  for (const part of inside.split(sep).filter(Boolean)) {
    current = resolve(current, part);
    if (!(await existingOutputDirectory(current, message))) return;
  }
}
function projectOutput(cwd: string, output: unknown) {
  if (
    typeof output !== 'string' ||
    !output ||
    isAbsolute(output) ||
    output.split(/[\\/]/).includes('..')
  )
    throw new Error(`Generator output must be project-relative: ${String(output)}`);
  const absolute = resolve(cwd, output);
  const path = relative(cwd, absolute);
  if (!path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path))
    throw new Error(`Generator output escapes the project: ${output}`);
  return { absolute, path, output };
}

async function existingOutputFile(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function safeProjectOutputs(
  cwd: string,
  outputs: readonly unknown[],
): Promise<string[]> {
  const result: string[] = [];
  for (const output of outputs) {
    const { absolute, path, output: name } = projectOutput(cwd, output);
    await validateOutputDirectory(
      cwd,
      dirname(absolute),
      'Generated output directory must be a real directory',
    );
    const target = await existingOutputFile(absolute);
    if (target && (target.isSymbolicLink() || !target.isFile()))
      throw new Error(`Generated output must be a regular file without symbolic links: ${name}`);
    result.push(path.split(sep).join('/'));
  }
  return result;
}

function hasMethods(value: unknown, methods: readonly string[]): value is object {
  return (
    typeof value === 'object' &&
    value !== null &&
    methods.every((method) => method in value && typeof Reflect.get(value, method) === 'function')
  );
}

function isTinfra(value: unknown): value is Tinfra<Bindings> {
  return (
    hasMethods(value, ['use', 'bind', 'with', 'start', 'sources', 'generators', 'webBinding']) &&
    'runtime' in value &&
    hasMethods(value.runtime, ['session', 'host'])
  );
}

/** Loads the configuration and builds the source adapter registry. */
export async function projects(
  cwd: string,
  selected: string | undefined,
  defaults: readonly Adapter[],
  load: LoadOptions = {},
) {
  const file = resolve(cwd, 'tinfra.config.ts');
  // What the file throws is the user's own error: Tinfra says where, and keeps it as the cause.
  const config = await loadDefaultExport(file, cwd, load).catch((cause: unknown) => {
    if (TinfraError.is(cause)) throw cause;
    throw new Error(`Cannot load ${file}: it failed while it was evaluated`, { cause });
  });
  if (!isTinfra(config))
    throw new Error(
      'Legacy config was removed; migrate to the tinfra object described in ADR 0012.',
    );
  const { adapters, output } = configuredAdapters(config);
  if (
    selected !== undefined &&
    !Object.hasOwn(config.sources(), selected) &&
    !config.generators().some(({ id, name }) => id === selected || name === selected)
  )
    throw new Error(`Unknown source binding or generator: ${selected}`);
  return { registry: adapterRegistry(defaults, adapters), tinfra: config, output };
}
