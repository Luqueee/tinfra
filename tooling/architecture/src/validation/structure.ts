import path from 'node:path';
import { listDirectory, realPath } from './registry/files';
import type { DirectoryEntry } from './registry/files';
import type { Diagnostic, PackageRecord, Policy, Registry } from './registry/model';

export type SourceInventory = { files: string[]; diagnostics: Diagnostic[] };
const extensions = new Set(['.ts', '.tsx', '.mts', '.cts']);
const relative = (root: string, file: string): string =>
  path.relative(root, file).split(path.sep).join('/');

function sourceFile(name: string): boolean {
  return extensions.has(path.extname(name));
}

function invalidSourceName(entry: DirectoryEntry): boolean {
  if (entry.name.startsWith('.')) return false;
  if (!entry.isDirectory && !(entry.isFile && sourceFile(entry.name))) return false;
  const name = entry.isDirectory ? entry.name : entry.name.replace(/\.[cm]?tsx?$/, '');
  return (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) ||
    (entry.isDirectory &&
      /^(?:utils|helpers|misc|common|stuff|shared-utils|manager|(?:part|chunk)-[0-9]+|[0-9]+)$/.test(
        name,
      ))
  );
}

async function collect(
  directory: string,
  root: string,
  files: string[],
  diagnostics: Diagnostic[],
): Promise<void> {
  for (const entry of await listDirectory(directory)) {
    const absolute = path.join(directory, entry.name);
    if (invalidSourceName(entry))
      diagnostics.push({
        ruleId: 'NAME-001',
        path: relative(root, absolute),
        message: 'Source names must be kebab-case and directories must not be generic catch-alls.',
      });
    if (entry.name.startsWith('.') || entry.isSymbolicLink) {
      diagnostics.push({
        ruleId: 'STRUCT-004',
        path: relative(root, absolute),
        message: 'Hidden paths and symlinks are forbidden in registered source roots.',
      });
      continue;
    }
    if (entry.isDirectory) await collect(absolute, root, files, diagnostics);
    else if (entry.isFile && sourceFile(entry.name)) files.push(absolute);
  }
}

type DirectoryContext = {
  root: string;
  sourceRoot: string;
  policy: Policy;
  diagnostics: Diagnostic[];
};
async function inspectDirectory(directory: string, context: DirectoryContext): Promise<void> {
  const { root, sourceRoot, policy, diagnostics } = context;
  const entries = (await listDirectory(directory)).filter((entry) => !entry.name.startsWith('.'));
  const sourceFiles = entries.filter((entry) => entry.isFile && sourceFile(entry.name));
  const children = entries.filter((entry) => entry.isDirectory);
  const pathName = relative(root, directory);
  const counts = [
    ['STRUCT-001', sourceFiles.length, policy.production.maxFilesPerDirectory],
    ['STRUCT-002', children.length, policy.production.maxSubdirectories],
    ['STRUCT-003', sourceFiles.length + children.length, policy.production.maxEntriesPerDirectory],
  ] as const;
  for (const [ruleId, actual, expected] of counts)
    if (actual > expected)
      diagnostics.push({
        ruleId,
        path: pathName,
        expected: `<= ${expected}`,
        actual: String(actual),
        message: `Directory exceeds ${ruleId} entry limit.`,
      });
  for (const child of children) await inspectDirectory(path.join(directory, child.name), context);
  const depth = path.relative(sourceRoot, directory).split(path.sep).filter(Boolean).length;
  if (depth > policy.production.maxFeatureDepth)
    diagnostics.push({
      ruleId: 'STRUCT-004',
      path: pathName,
      expected: `depth <= ${policy.production.maxFeatureDepth}`,
      actual: String(depth),
      message: 'Directory exceeds maximum source depth.',
    });
}

function registeredPackageRoot(root: string, item: PackageRecord): string {
  return path.resolve(root, item.path);
}

async function inspectPackageSource(
  root: string,
  item: PackageRecord,
  policy: Policy,
  inventory: SourceInventory,
): Promise<void> {
  const sourceRoot = path.join(registeredPackageRoot(root, item), 'src');
  try {
    if (
      (await realPath(sourceRoot)) !==
      path.join(await realPath(root), path.relative(root, sourceRoot))
    )
      throw new Error('source root contains a symlink');
    await collect(sourceRoot, root, inventory.files, inventory.diagnostics);
    await inspectDirectory(sourceRoot, {
      root,
      sourceRoot,
      policy,
      diagnostics: inventory.diagnostics,
    });
  } catch (cause) {
    inventory.diagnostics.push({
      ruleId: 'REGISTRY-001',
      path: item.path,
      message: `Cannot inspect package source: ${String(cause)}`,
    });
  }
}

async function inspectPackages(
  root: string,
  registry: Registry,
  policy: Policy,
  inventory: SourceInventory,
): Promise<void> {
  const { diagnostics } = inventory;
  const repository = await realPath(root);
  for (const item of registry.packages) {
    const packageRoot = registeredPackageRoot(root, item);
    if (!packageRoot.startsWith(`${path.resolve(root)}${path.sep}`)) {
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: item.path,
        message: 'Registered package path escapes the repository.',
      });
      continue;
    }
    let actualRoot: string;
    try {
      actualRoot = await realPath(packageRoot);
    } catch {
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: item.path,
        message: 'Registered package path does not exist.',
      });
      continue;
    }
    if (!actualRoot.startsWith(`${repository}${path.sep}`)) {
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: item.path,
        message: 'Registered package resolves outside the repository.',
      });
      continue;
    }
    await inspectPackageSource(root, item, policy, inventory);
  }
}

async function inspectTooling(
  root: string,
  registry: Registry,
  policy: Policy,
  inventory: SourceInventory,
): Promise<void> {
  const { files, diagnostics } = inventory;
  const repository = await realPath(root);
  for (const source of registry.toolingRoots ?? []) {
    const sourceRoot = path.resolve(root, source);
    try {
      if (
        !/^tooling\/[^/]+\/src$/.test(source) ||
        (await realPath(sourceRoot)) !== path.join(repository, path.relative(root, sourceRoot))
      )
        throw new Error('invalid tooling root');
      await collect(sourceRoot, root, files, diagnostics);
      await inspectDirectory(sourceRoot, { root, sourceRoot, policy, diagnostics });
    } catch (cause) {
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: source,
        message: `Cannot inspect tooling source: ${String(cause)}`,
      });
    }
  }
}

export async function inventorySources(
  root: string,
  registry: Registry,
  policy: Policy,
): Promise<SourceInventory> {
  const inventory: SourceInventory = { files: [], diagnostics: [] };
  await inspectPackages(root, registry, policy, inventory);
  await inspectTooling(root, registry, policy, inventory);
  return inventory;
}
