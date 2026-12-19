import path from 'node:path';
import { readJson, realPath } from './files';
import type { Diagnostic, PackageRecord, Registry } from './model';
import { manifestDiagnostics } from '../dependencies/manifest';

const relative = (root: string, file: string): string =>
  path.relative(root, file).split(path.sep).join('/');
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
async function manifestAt(file: string): Promise<Record<string, unknown> | undefined> {
  try {
    const value = await readJson(file);
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
function workspaceDependencies(manifest: Record<string, unknown>): string[] {
  if (!isObject(manifest.dependencies)) return [];
  return Object.keys(manifest.dependencies)
    .filter((name) => name.startsWith('@tinfra/') || name === 'tinfra')
    .toSorted();
}
async function checkEntry(
  root: string,
  packagePath: string,
  entry: string,
  diagnostics: Diagnostic[],
): Promise<void> {
  const packageRoot = path.resolve(root, packagePath);
  const entryPath = path.resolve(root, entry);
  if (!entryPath.startsWith(`${packageRoot}${path.sep}`)) {
    diagnostics.push({
      ruleId: 'EXPORT-004',
      path: entry,
      message: 'Package entry point escapes its registered root.',
    });
    return;
  }
  try {
    if (!(await Bun.file(entryPath).stat()).isFile()) throw new Error('not a file');
  } catch {
    diagnostics.push({
      ruleId: 'EXPORT-004',
      path: entry,
      message: 'Registered package entry point does not exist.',
    });
  }
}
async function checkPackage(
  root: string,
  item: PackageRecord,
  diagnostics: Diagnostic[],
): Promise<void> {
  const packageRoot = path.resolve(root, item.path);
  try {
    if (!(await realPath(packageRoot)).startsWith(`${await realPath(root)}${path.sep}`))
      throw new Error('outside repository');
  } catch {
    diagnostics.push({
      ruleId: 'REGISTRY-001',
      path: item.path,
      message: 'Package path is missing or resolves outside the repository.',
    });
    return;
  }
  const file = path.join(packageRoot, 'package.json');
  const manifest = await manifestAt(file);
  if (!manifest || manifest.name !== item.name) {
    diagnostics.push({
      ruleId: 'REGISTRY-001',
      path: relative(root, file),
      message: 'Registered package name must match package.json.',
    });
    return;
  }
  diagnostics.push(...manifestDiagnostics(item, manifest));
  const actual = workspaceDependencies(manifest);
  const expected = item.dependencies.toSorted();
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    diagnostics.push({
      ruleId: 'DEPS-005',
      path: relative(root, file),
      expected: expected.join(', '),
      actual: actual.join(', '),
      message: 'Registry workspace dependencies must match package.json.',
    });
  for (const entry of item.entryPoints) await checkEntry(root, item.path, entry, diagnostics);
  if (item.profile === 'cli' && item.entryPoints.length === 0)
    await checkExecutable(root, item.path, manifest.bin, diagnostics);
}
async function checkExecutable(
  root: string,
  packagePath: string,
  bin: unknown,
  diagnostics: Diagnostic[],
): Promise<void> {
  const values = isObject(bin) ? Object.values(bin) : [];
  const sources = values.flatMap((value) =>
    typeof value === 'string' && /^\.\/dist\/[\w/-]+\.js$/.test(value)
      ? [value.replace(/^\.\/dist\//, 'src/').replace(/\.js$/, '.ts')]
      : [],
  );
  if (sources.length === 0 || sources.length !== values.length) {
    diagnostics.push({
      ruleId: 'EXPORT-004',
      path: `${packagePath}/package.json`,
      message: 'An executable-only CLI package must register a valid bin.',
    });
    return;
  }
  for (const source of sources)
    await checkEntry(root, packagePath, `${packagePath}/${source}`, diagnostics);
}
function checkModuleEdges(
  item: Registry['modules'][number],
  registry: Registry,
  diagnostics: Diagnostic[],
): void {
  for (const target of item.allowedModules)
    if (!registry.modules.some((module) => module.id === target))
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: item.path,
        message: `Unknown allowed module edge ${target}.`,
      });
}

function checkModuleOwnership(
  item: Registry['modules'][number],
  registry: Registry,
  diagnostics: Diagnostic[],
): void {
  const owner = registry.packages.find((pkg) => pkg.name === item.package);
  const toolingRoot = (registry.toolingRoots ?? []).find(
    (source) => path.dirname(source) === item.package,
  );
  const sourceRoot = owner ? `${owner.path}/src` : toolingRoot;
  const parent = registry.modules.find(
    (module) => module.package === item.package && path.dirname(item.path) === module.path,
  );
  if (
    !sourceRoot ||
    (owner && !owner.modules.includes(item.id)) ||
    (path.dirname(item.path) !== sourceRoot && !parent)
  )
    diagnostics.push({
      ruleId: 'REGISTRY-001',
      path: item.path,
      message: 'Module must be registered by its owner under package src/.',
    });
}

async function checkModuleEntries(
  root: string,
  item: Registry['modules'][number],
  registry: Registry,
  diagnostics: Diagnostic[],
): Promise<void> {
  const moduleRoot = path.resolve(root, item.path);
  for (const entry of item.entryPoints) {
    await checkEntry(root, item.path, entry, diagnostics);
    const entryPath = path.resolve(root, entry);
    const child = registry.modules.find((module) => {
      const childRoot = path.resolve(root, module.path);
      return (
        module.package === item.package &&
        childRoot.startsWith(`${moduleRoot}${path.sep}`) &&
        entryPath.startsWith(`${childRoot}${path.sep}`)
      );
    });
    if (child)
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: entry,
        message: `Module entry is owned by nested module ${child.id}.`,
      });
  }
}

async function checkModules(
  root: string,
  registry: Registry,
  diagnostics: Diagnostic[],
): Promise<void> {
  const moduleIds = new Set<string>();
  const modulePaths = new Set<string>();
  for (const item of registry.modules) {
    const absolute = path.resolve(root, item.path);
    if (moduleIds.has(item.id))
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: item.path,
        message: `Duplicate module registration ${item.id}.`,
      });
    if (modulePaths.has(absolute))
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: item.path,
        message: 'Multiple modules claim the same source path.',
      });
    moduleIds.add(item.id);
    modulePaths.add(absolute);
    checkModuleOwnership(item, registry, diagnostics);
    await checkModuleEntries(root, item, registry, diagnostics);
    checkModuleEdges(item, registry, diagnostics);
  }
}
export async function registryDiagnostics(root: string, registry: Registry): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  const packageNames = new Set<string>();
  for (const item of registry.packages) {
    if (packageNames.has(item.name))
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: item.path,
        message: `Duplicate package registration ${item.name}.`,
      });
    packageNames.add(item.name);
    await checkPackage(root, item, diagnostics);
    for (const moduleId of item.modules)
      if (
        !registry.modules.some((module) => module.id === moduleId && module.package === item.name)
      )
        diagnostics.push({
          ruleId: 'REGISTRY-001',
          path: item.path,
          message: `Package references unregistered module ${moduleId}.`,
        });
  }
  await checkModules(root, registry, diagnostics);
  return diagnostics;
}
