import path from 'node:path';
import type ts from 'typescript';
import { declaresOptionalPeer, entrySpecifier } from './dependencies/manifest';
import type { Diagnostic, ModuleRecord, PackageRecord, Registry } from './registry/model';

export type EdgeContext = {
  root: string;
  registry: Registry;
  options: ts.CompilerOptions;
  diagnostics: Diagnostic[];
  program?: ts.Program;
};
export type EdgeTarget = {
  file: string;
  target: string;
  specifier: string;
  owners?: string[] | null;
};
const relative = (root: string, file: string): string =>
  path.relative(root, file).split(path.sep).join('/');

export function moduleFor(
  file: string,
  modules: ModuleRecord[],
  root: string,
): ModuleRecord | undefined {
  return modules
    .filter((item) => file.startsWith(`${path.resolve(root, item.path)}${path.sep}`))
    .toSorted((a, b) => b.path.length - a.path.length)[0];
}
export function packageFor(
  file: string,
  packages: PackageRecord[],
  root: string,
): PackageRecord | undefined {
  return packages
    .filter((item) => file.startsWith(`${path.resolve(root, item.path)}${path.sep}`))
    .toSorted((a, b) => b.path.length - a.path.length)[0];
}
function checkPackageBarrelEdge(edge: EdgeTarget, context: EdgeContext, isEntry: boolean): void {
  const { file, target, specifier } = edge;
  const { root, registry, diagnostics } = context;
  if (
    !isEntry &&
    packageFor(file, registry.packages, root) === packageFor(target, registry.packages, root)
  )
    diagnostics.push({
      ruleId: 'MODULE-002',
      path: relative(root, file),
      actual: specifier,
      message: 'Package barrels may only export registered module entry points.',
    });
}
function checkPackageEntry(
  edge: EdgeTarget,
  context: EdgeContext,
  source: ModuleRecord | undefined,
): void {
  if (!source) return;
  const { root, registry, diagnostics } = context;
  const targetPackage = packageFor(edge.target, registry.packages, root);
  if (
    !targetPackage ||
    !targetPackage.entryPoints.some((entry) => path.resolve(root, entry) === edge.target)
  )
    return;
  if (source.package === targetPackage.name) {
    diagnostics.push({
      ruleId: 'MODULE-002',
      path: relative(root, edge.file),
      actual: edge.specifier,
      message: 'A module may not import its own package barrel.',
    });
    return;
  }
  checkBarrelOwners(edge, context, source);
}

function checkBarrelOwners(edge: EdgeTarget, context: EdgeContext, source: ModuleRecord): void {
  const { root, diagnostics } = context;
  if (edge.owners == null) {
    diagnostics.push({
      ruleId: 'MODULE-001',
      path: relative(root, edge.file),
      actual: edge.specifier,
      message: 'Package entry symbol ownership could not be resolved.',
    });
    return;
  }
  for (const id of edge.owners) {
    if (!source.allowedModules.includes(id))
      diagnostics.push({
        ruleId: 'MODULE-001',
        path: relative(root, edge.file),
        actual: edge.specifier,
        message: `Module ${source.id} cannot depend on package entry exposing ${id}; register the module dependency.`,
      });
  }
}

export function checkModuleEdge(edge: EdgeTarget, context: EdgeContext): void {
  const { file, target, specifier } = edge;
  const { root, registry, diagnostics } = context;
  const sourceModule = moduleFor(file, registry.modules, root);
  const targetModule = moduleFor(target, registry.modules, root);
  if (!targetModule) {
    checkPackageEntry(edge, context, sourceModule);
    return;
  }
  const isEntry = targetModule.entryPoints.some((entry) => path.resolve(root, entry) === target);
  if (!sourceModule) {
    checkPackageBarrelEdge(edge, context, isEntry);
    return;
  }
  if (targetModule.id === sourceModule.id) {
    if (isEntry)
      diagnostics.push({
        ruleId: 'MODULE-002',
        path: relative(root, file),
        actual: specifier,
        message: 'A module may not import its own entry point.',
      });
    return;
  }
  if (!sourceModule.allowedModules.includes(targetModule.id))
    diagnostics.push({
      ruleId: 'MODULE-001',
      path: relative(root, file),
      actual: specifier,
      message: `Module ${sourceModule.id} cannot depend on ${targetModule.id}.`,
    });
  if (
    packageFor(file, registry.packages, root) === packageFor(target, registry.packages, root) &&
    !isEntry
  )
    diagnostics.push({
      ruleId: 'MODULE-002',
      path: relative(root, file),
      actual: specifier,
      message: 'Cross-module imports must use a registered entry point.',
    });
}
function checkTargetOwnership(
  target: string,
  targetPackage: PackageRecord | undefined,
  context: EdgeContext,
): void {
  const { root, registry, diagnostics } = context;
  if (
    targetPackage &&
    !moduleFor(target, registry.modules, root) &&
    !targetPackage.entryPoints.some((entry) => path.resolve(root, entry) === target)
  )
    diagnostics.push({
      ruleId: 'REGISTRY-001',
      path: relative(root, target),
      message: 'Resolved workspace source is not owned by a registered module.',
    });
}
function isPublicImport(edge: EdgeTarget, item: PackageRecord, root: string): boolean {
  return item.entryPoints.some(
    (entry) =>
      path.resolve(root, entry) === edge.target && entrySpecifier(item, entry) === edge.specifier,
  );
}
export async function checkPackageEdge(edge: EdgeTarget, context: EdgeContext): Promise<void> {
  const { file, target, specifier } = edge;
  const { root, registry, diagnostics } = context;
  const sourcePackage = packageFor(file, registry.packages, root);
  const targetPackage = packageFor(target, registry.packages, root);
  if (
    targetPackage &&
    sourcePackage &&
    targetPackage.name !== sourcePackage.name &&
    !sourcePackage.dependencies.includes(targetPackage.name) &&
    !(await declaresOptionalPeer(root, sourcePackage, targetPackage.name))
  )
    diagnostics.push({
      ruleId: 'DEPS-005',
      path: relative(root, file),
      actual: specifier,
      message: `Workspace package ${targetPackage.name} is not an allowed dependency of ${sourcePackage.name}.`,
    });
  if (
    targetPackage &&
    targetPackage !== sourcePackage &&
    !isPublicImport(edge, targetPackage, root)
  )
    diagnostics.push({
      ruleId: 'MODULE-006',
      path: relative(root, file),
      actual: specifier,
      message: 'Cross-workspace imports must use a registered public package name.',
    });
  checkTargetOwnership(target, targetPackage, context);
}
