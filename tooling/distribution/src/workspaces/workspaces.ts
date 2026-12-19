import { resolve } from 'node:path';

interface Entry {
  name: string;
  source: string;
  output: string;
}
export interface DistributionPackage {
  name: string;
  path: string;
  dependencies: string[];
  private?: true;
  entries: Entry[];
  bin?: Entry[];
}
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new Error('Expected object in distribution metadata');
  return value;
}
function strings(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item: unknown) => typeof item === 'string'))
    throw new Error('Expected string list in distribution metadata');
  return value;
}
async function read(root: string, path: string): Promise<Record<string, unknown>> {
  return object(await Bun.file(resolve(root, path)).json());
}
export async function goAnalyzerDistribution(root: string): Promise<{
  version: string;
  targets: readonly { os: string; cpu: string; goarch: string }[];
}> {
  const manifest = await read(root, 'packages/cli/package.json');
  const version = manifest.version;
  if (
    typeof version !== 'string' ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)
  )
    throw new Error('Invalid CLI package version');
  const dependencies = object(manifest.optionalDependencies);
  const library = await read(root, 'packages/tinfra/package.json');
  const peers = object(library.peerDependencies);
  const meta = object(library.peerDependenciesMeta);
  const targets = [
    { os: 'linux', cpu: 'x64', goarch: 'amd64' },
    { os: 'darwin', cpu: 'arm64', goarch: 'arm64' },
  ];
  for (const { os, cpu } of targets) {
    const name = `@tinfra/discovery-go-${os}-${cpu}`;
    if (
      dependencies[name] !== version ||
      peers[name] !== version ||
      object(meta[name]).optional !== true ||
      library.version !== version
    )
      throw new Error(`${name} must be pinned to matching CLI and library version ${version}`);
  }
  return { version, targets };
}
function entry(path: string, name: string, conditions: unknown): Entry {
  const value = object(conditions);
  if (
    !(name === '.' || /^\.\/[a-zA-Z0-9/_-]+$/.test(name)) ||
    Object.keys(value).some((key) => key !== 'types' && key !== 'import') ||
    typeof value.types !== 'string' ||
    typeof value.import !== 'string' ||
    !/^\.\/dist\/[a-zA-Z0-9/_-]+\.d\.ts$/.test(value.types) ||
    value.import !== value.types.replace(/\.d\.ts$/, '.js')
  )
    throw new Error(`Unsupported public entry ${path}:${name}`);
  const source = `${path}/src/${value.types.slice('./dist/'.length).replace(/\.d\.ts$/, '.ts')}`;
  return { name, source, output: `${path}/${value.import.slice(2)}` };
}

function binEntries(path: string, value: unknown): Entry[] {
  if (value === undefined) return [];
  return Object.entries(object(value)).map(([name, output]) => {
    if (
      !/^[\w-]+$/.test(name) ||
      typeof output !== 'string' ||
      !/^\.\/dist\/[a-zA-Z0-9/_-]+\.js$/.test(output)
    )
      throw new Error(`Unsupported executable ${path}:${name}`);
    return {
      name,
      source: `${path}/src/${output.slice('./dist/'.length).replace(/\.js$/, '.ts')}`,
      output: `${path}/${output.slice(2)}`,
    };
  });
}
function validateEntries(
  record: Record<string, unknown>,
  result: { entries: Entry[]; bin: Entry[]; path: string; hasExports: boolean },
): void {
  const approved = strings(record.entryPoints);
  const executableOnly = record.profile === 'cli' && result.bin.length > 0 && result.hasExports;
  const actual = result.entries
    .map((item) => item.source)
    .toSorted()
    .join('\0');
  if ((!result.entries.length && !executableOnly) || actual !== approved.toSorted().join('\0'))
    throw new Error(`Public entry mismatch: ${result.path}`);
}
async function distributionPackage(
  root: string,
  record: Record<string, unknown>,
  names: unknown[],
): Promise<DistributionPackage> {
  const path = String(record.path);
  const manifest = await read(root, `${path}/package.json`);
  if (manifest.name !== record.name) throw new Error(`Package name mismatch: ${path}`);
  const dependencies = strings(record.dependencies);
  const declared = Object.entries(object(manifest.dependencies ?? {}))
    .filter(
      ([name, version]) =>
        names.includes(name) ||
        name.startsWith('@tinfra/') ||
        name === 'tinfra' ||
        (typeof version === 'string' && version.startsWith('workspace:')),
    )
    .map(([name]) => name);
  if (
    new Set(dependencies).size !== dependencies.length ||
    dependencies.some((name) => !names.includes(name)) ||
    dependencies.toSorted().join('\0') !== declared.toSorted().join('\0')
  )
    throw new Error(`Package dependency mismatch: ${path}`);
  const entries = Object.entries(object(manifest.exports ?? {})).map(([name, value]) =>
    entry(path, name, value),
  );
  const bin = binEntries(path, manifest.bin);
  validateEntries(record, { entries, bin, path, hasExports: manifest.exports !== undefined });
  return {
    bin,
    name: String(record.name),
    path,
    dependencies,
    entries,
    ...(manifest.private === true ? { private: true } : {}),
  };
}
function orderPackages(packages: DistributionPackage[]): DistributionPackage[] {
  const ordered: DistributionPackage[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(item: DistributionPackage): void {
    if (visited.has(item.name)) return;
    if (visiting.has(item.name)) throw new Error(`Workspace dependency cycle: ${item.name}`);
    visiting.add(item.name);
    for (const name of item.dependencies) {
      const dependency = packages.find((candidate) => candidate.name === name);
      if (!dependency) throw new Error(`Unregistered dependency: ${name}`);
      visit(dependency);
    }
    visiting.delete(item.name);
    visited.add(item.name);
    ordered.push(item);
  }
  for (const item of packages) visit(item);
  return ordered;
}
export async function distributionPackages(root: string): Promise<DistributionPackage[]> {
  const paths = strings((await read(root, 'package.json')).workspaces);
  const registry = (await read(root, 'tooling/policies/registry.json')).packages;
  if (
    !Array.isArray(registry) ||
    new Set(paths).size !== paths.length ||
    paths.some((path) => !/^packages\/[a-zA-Z0-9/_-]+$/.test(path))
  )
    throw new Error('Invalid workspace paths or registry');
  const records = registry.map(object);
  if (
    records.length !== paths.length ||
    new Set(records.map((record) => record.path)).size !== records.length ||
    records.some((record) => typeof record.path !== 'string' || !paths.includes(record.path))
  )
    throw new Error('Workspace and registry packages differ');
  const names = records.map((record) => record.name);
  if (names.some((name) => typeof name !== 'string') || new Set(names).size !== names.length)
    throw new Error('Invalid registry package names');
  return orderPackages(
    await Promise.all(records.map((record) => distributionPackage(root, record, names))),
  );
}

export function packageClosure(
  packages: DistributionPackage[],
  name: string,
): DistributionPackage[] {
  const required = new Set([name]);
  for (const item of packages.toReversed()) {
    if (required.has(item.name))
      for (const dependency of item.dependencies) required.add(dependency);
  }
  if (!packages.some((item) => item.name === name)) throw new Error(`Unknown package: ${name}`);
  return packages.filter((item) => required.has(item.name));
}
