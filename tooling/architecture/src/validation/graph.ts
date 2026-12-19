import path from 'node:path';
import { readText } from './registry/files';
import ts from 'typescript';
import type { Diagnostic, Registry } from './registry/model';
import { checkModuleEdge, checkPackageEdge, moduleFor, packageFor } from './edge-policy';
import type { EdgeContext, EdgeTarget } from './edge-policy';
import { configuredOptions } from './dependencies/compiler-options';
import { imports, isRuntimeBuiltin } from './dependencies/imports';
import { declaresDependency, entrySpecifier } from './dependencies/manifest';
import { barrelOwners } from './project-rules/barrel-ownership';

export type GraphResult = { edges: Map<string, Set<string>>; diagnostics: Diagnostic[] };
const relative = (root: string, file: string): string =>
  path.relative(root, file).split(path.sep).join('/');

function packageName(specifier: string): string {
  return specifier.startsWith('@')
    ? specifier.split('/').slice(0, 2).join('/')
    : (specifier.split('/')[0] ?? specifier);
}
function isTestPath(file: string): boolean {
  return file
    .split(path.sep)
    .some((part) =>
      ['test', 'tests', 'typetest', 'fixture', 'fixtures', 'examples'].includes(part),
    );
}

async function checkExternal(file: string, specifier: string, context: EdgeContext): Promise<void> {
  if (specifier.startsWith('.') || specifier.startsWith('#')) return;
  if (!context.registry.externalDependencies.includes(packageName(specifier)))
    context.diagnostics.push({
      ruleId: 'DEPS-004',
      path: relative(context.root, file),
      actual: specifier,
      message: 'External dependency is absent from the policy registry.',
    });
  const owner = packageFor(file, context.registry.packages, context.root);
  if (!owner || (await declaresDependency(context.root, owner, packageName(specifier)))) return;
  context.diagnostics.push({
    ruleId: 'DEPS-005',
    path: relative(context.root, file),
    actual: specifier,
    message: 'Production external imports must be declared in package dependencies.',
  });
}
function isPackageEntry(file: string, registry: Registry, root: string): boolean {
  return registry.packages.some((item) =>
    item.entryPoints.some((entry) => path.resolve(root, entry) === file),
  );
}

function isSourceTarget(target: string, registry: Registry, root: string): boolean {
  if (moduleFor(target, registry.modules, root) || isPackageEntry(target, registry, root))
    return true;
  return (registry.toolingRoots ?? []).some((source) =>
    target.startsWith(`${path.resolve(root, source)}${path.sep}`),
  );
}

function checkForbiddenTarget(file: string, target: string, context: EdgeContext): void {
  const { root, registry, diagnostics } = context;
  if (isTestPath(target))
    diagnostics.push({
      ruleId: 'MODULE-003',
      path: relative(root, file),
      actual: relative(root, target),
      message: 'Production source may not import test code, fixtures, or examples.',
    });
  if (
    packageFor(file, registry.packages, root) &&
    (registry.toolingRoots ?? []).some((source) =>
      target.startsWith(`${path.resolve(root, source)}${path.sep}`),
    )
  )
    diagnostics.push({
      ruleId: 'MODULE-003',
      path: relative(root, file),
      actual: relative(root, target),
      message: 'Production packages may not import tooling source.',
    });
}
function checkUnauthorizedTarget(
  edge: EdgeTarget,
  context: EdgeContext,
  external: boolean | undefined,
): void {
  const { file, target, specifier } = edge;
  const { root, registry, diagnostics } = context;
  if (
    !external &&
    !path.relative(root, target).startsWith(`..${path.sep}`) &&
    /\.[cm]?tsx?$/.test(target) &&
    !(path.extname(specifier) && target.endsWith(`.d${path.extname(specifier)}.ts`)) &&
    !isSourceTarget(target, registry, root)
  )
    diagnostics.push({
      ruleId: 'STRUCT-007',
      path: relative(root, file),
      actual: relative(root, target),
      message: 'Resolved TypeScript import must live under an authorized source root.',
    });
}
function resolvedEdge(
  source: ts.SourceFile,
  specifier: string,
  target: string,
  context: EdgeContext,
): EdgeTarget {
  const { root, registry, program } = context;
  const owners =
    isPackageEntry(target, registry, root) && program
      ? barrelOwners(source, specifier, target, { root, registry, program })
      : undefined;
  return owners === undefined
    ? { file: source.fileName, target, specifier }
    : { file: source.fileName, target, specifier, owners };
}
async function inspectEdge(
  source: ts.SourceFile,
  specifier: string,
  edges: Set<string>,
  context: EdgeContext & { readonly workspaceEntries: ReadonlyMap<string, string> },
): Promise<void> {
  const file = source.fileName;
  const { root, registry, options, diagnostics, workspaceEntries } = context;
  if (isRuntimeBuiltin(specifier)) return;
  const registeredEntry = workspaceEntries.get(specifier);
  const resolved = ts.resolveModuleName(specifier, file, options, ts.sys).resolvedModule;
  const targetName = registeredEntry
    ? path.resolve(root, registeredEntry)
    : resolved?.resolvedFileName;
  if (!targetName) {
    await checkExternal(file, specifier, context);
    diagnostics.push({
      ruleId: 'DEPS-002',
      path: relative(root, file),
      actual: specifier,
      message: 'Import cannot be resolved with the repository TypeScript configuration.',
    });
    return;
  }
  const target = path.resolve(targetName);
  const edge = resolvedEdge(source, specifier, target, context);
  checkUnauthorizedTarget(edge, context, resolved?.isExternalLibraryImport);
  checkForbiddenTarget(file, target, context);
  checkModuleEdge(edge, context);
  await checkPackageEdge(edge, context);
  if (!packageFor(target, registry.packages, root)) await checkExternal(file, specifier, context);
  if (isSourceTarget(target, registry, root)) edges.add(target);
}

function registeredWorkspaceEntries(registry: Registry): ReadonlyMap<string, string> {
  return new Map(
    registry.packages.flatMap((item) =>
      item.entryPoints.map((entry) => [entrySpecifier(item, entry), entry] as const),
    ),
  );
}
export async function resolveGraph(
  root: string,
  files: string[],
  registry: Registry,
): Promise<GraphResult> {
  const diagnostics: Diagnostic[] = [];
  const edges = new Map<string, Set<string>>();
  const options = configuredOptions(root, diagnostics);
  const programOptions = { ...options, noLib: true };
  const host = ts.createCompilerHost(programOptions);
  const workspaceEntries = registeredWorkspaceEntries(registry);
  host.resolveModuleNames = (names, containingFile) =>
    names.map((name) => {
      const entry = workspaceEntries.get(name);
      return ts.resolveModuleName(
        entry ? path.resolve(root, entry) : name,
        containingFile,
        programOptions,
        host,
      ).resolvedModule;
    });
  const program = ts.createProgram(files, programOptions, host);
  const context = { root, registry, options, diagnostics, program, workspaceEntries };
  for (const file of files) {
    if (
      !moduleFor(file, registry.modules, root) &&
      !isPackageEntry(file, registry, root) &&
      !(registry.toolingRoots ?? []).some(
        (source) => path.resolve(root, source, 'index.ts') === file,
      )
    )
      diagnostics.push({
        ruleId: 'REGISTRY-001',
        path: relative(root, file),
        message: 'Production source is not owned by a registered module.',
      });
    const source = ts.createSourceFile(file, await readText(file), ts.ScriptTarget.Latest, true);
    const dependencies = new Set<string>();
    edges.set(file, dependencies);
    for (const specifier of imports(source, root, diagnostics))
      await inspectEdge(source, specifier, dependencies, context);
  }
  return { edges, diagnostics };
}
