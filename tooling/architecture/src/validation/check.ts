import path from 'node:path';
import ts from 'typescript';
import type { Diagnostic, ExceptionRecord, Policy } from './registry/model';
import { resolveGraph } from './graph';
import { cycleDiagnostics } from './dependencies/cycles';
import { loadPolicies } from './registry/policy';
import { registryDiagnostics } from './registry/registry';
import { sourceDiagnostics, suppressionDiagnostics } from './rules';
import { repositorySources, separationDiagnostics } from './separation';
import { inventorySources } from './structure';
import { testPolicyDiagnostics } from './dependencies/test-policy';
import { configPolicyDiagnostics } from './project-rules/config-policy';
import { sourceEscapeDiagnostics } from './project-rules/source-escape';
import { profileDiagnostics } from './registry/profiles';
import { moduleCycleDiagnostics } from './registry/module-cycles';
import { executionDiagnostics } from './project-rules/execution';
import { driverShapeDiagnostics } from './project-rules/drivers';
import { engineShapeDiagnostics } from './project-rules/engines';
import { publicEffectDiagnostics } from './project-rules/public-effect';

function compare(a: Diagnostic, b: Diagnostic): number {
  return (
    a.path.localeCompare(b.path) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    a.ruleId.localeCompare(b.ruleId) ||
    a.message.localeCompare(b.message)
  );
}
function applyExceptions(diagnostics: Diagnostic[], exceptions: ExceptionRecord[]): Diagnostic[] {
  const used = new Set<number>();
  const remaining = diagnostics.filter((diagnostic) => {
    const index = exceptions.findIndex(
      (exception, candidate) =>
        !used.has(candidate) &&
        exception.ruleId === diagnostic.ruleId &&
        exception.path === diagnostic.path,
    );
    if (index < 0) return true;
    used.add(index);
    return false;
  });
  exceptions.forEach((exception, index) => {
    if (!used.has(index))
      remaining.push({
        ruleId: 'POLICY-001',
        path: 'tooling/policies/exceptions.json',
        message: `Unused exception ${exception.ruleId} for ${exception.path}.`,
      });
  });
  return remaining;
}
function checkSpecifier(
  source: ts.SourceFile,
  node: ts.StringLiteralLike,
  root: string,
  diagnostics: Diagnostic[],
): void {
  const specifier = node.text;
  if (!specifier.startsWith('.')) return;
  const filePath = path.relative(root, source.fileName).split(path.sep).join('/');
  const point = source.getLineAndCharacterOfPosition(node.getStart(source));
  // TypeScript resolves the generated project view only by its file name.
  const view = filePath.startsWith('examples/') && specifier.endsWith('/.tinfra/project.mjs');
  if (!view && /\.(?:[cm]?ts|[cm]?js|tsx|jsx)$/.test(specifier))
    diagnostics.push({
      ruleId: 'MODULE-004',
      path: filePath,
      line: point.line + 1,
      column: point.character + 1,
      actual: specifier,
      message: 'Relative TypeScript imports must be extensionless; remove the extension.',
    });
  if (/(^|\/)index(?:\.[^/]*)?$/.test(specifier))
    diagnostics.push({
      ruleId: 'MODULE-005',
      path: filePath,
      line: point.line + 1,
      column: point.character + 1,
      actual: specifier,
      message: 'Do not import an explicit directory index; import the directory instead.',
    });
}
function parseDiagnostics(root: string, files: string[]): Diagnostic[] {
  const program = ts.createProgram(files, { noResolve: true, noLib: true });
  return program.getSyntacticDiagnostics().map((diagnostic) => {
    const source = diagnostic.file;
    const point = source?.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    return {
      ruleId: 'DEPS-002',
      path: path
        .relative(root, source?.fileName ?? '')
        .split(path.sep)
        .join('/'),
      ...(point ? { line: point.line + 1, column: point.character + 1 } : {}),
      message: `TypeScript syntax could not be analyzed: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`,
    };
  });
}
function importTypeSpecifier(node: ts.Node): ts.StringLiteralLike | undefined {
  if (!ts.isImportTypeNode(node) || !ts.isLiteralTypeNode(node.argument)) return undefined;
  return ts.isStringLiteralLike(node.argument.literal) ? node.argument.literal : undefined;
}

function syntaxDiagnostics(root: string, files: string[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      ts.sys.readFile(file) ?? '',
      ts.ScriptTarget.Latest,
      true,
    );
    diagnostics.push(...suppressionDiagnostics(source, root));
    const visit = (node: ts.Node): void => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteralLike(node.moduleSpecifier)
      )
        checkSpecifier(source, node.moduleSpecifier, root, diagnostics);
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments[0] &&
        ts.isStringLiteralLike(node.arguments[0])
      )
        checkSpecifier(source, node.arguments[0], root, diagnostics);
      const typeSpecifier = importTypeSpecifier(node);
      if (typeSpecifier) checkSpecifier(source, typeSpecifier, root, diagnostics);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return diagnostics;
}
async function fileDiagnostics(
  root: string,
  files: string[],
  policy: Policy,
): Promise<Diagnostic[]> {
  return (await Promise.all(files.map((file) => sourceDiagnostics(file, root, policy)))).flat();
}
export async function validateArchitecture(root = process.cwd()): Promise<Diagnostic[]> {
  const loaded = await loadPolicies(root);
  if (!loaded.policy || !loaded.registry || !loaded.exceptions || loaded.diagnostics.length)
    return loaded.diagnostics.toSorted(compare);
  const { policy, registry, exceptions } = loaded;
  const inventory = await inventorySources(root, registry, policy);
  const graph = await resolveGraph(root, inventory.files, registry);
  const diagnostics = [
    ...inventory.diagnostics,
    ...(await registryDiagnostics(root, registry)),
    ...(await profileDiagnostics(root, policy, registry)),
    ...moduleCycleDiagnostics(registry),
    ...(await configPolicyDiagnostics(root, registry)),
    ...(await sourceEscapeDiagnostics(root)),
    ...(await testPolicyDiagnostics(root, registry, policy.tests)),
    ...executionDiagnostics(root, inventory.files, registry),
    ...publicEffectDiagnostics(root, registry),
    ...(await engineShapeDiagnostics(root)),
    ...(await driverShapeDiagnostics(root, registry)),
    ...graph.diagnostics,
    ...cycleDiagnostics(root, graph.edges),
    ...(await separationDiagnostics(root, inventory.files, registry)),
    ...syntaxDiagnostics(root, await repositorySources(root)),
    ...parseDiagnostics(root, inventory.files),
    ...(await fileDiagnostics(root, inventory.files, policy)),
  ];
  return applyExceptions(diagnostics, exceptions).toSorted(compare);
}
if (import.meta.main) {
  const diagnostics = await validateArchitecture();
  if (Bun.argv.includes('--json')) console.log(JSON.stringify(diagnostics, null, 2));
  else
    for (const diagnostic of diagnostics)
      console.error(
        `${diagnostic.ruleId} ${diagnostic.path}${diagnostic.line ? `:${diagnostic.line}:${diagnostic.column}` : ''}: ${diagnostic.message}`,
      );
  if (diagnostics.length > 0) process.exitCode = 1;
}
