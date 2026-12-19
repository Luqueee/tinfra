import path from 'node:path';
import ts from 'typescript';
import type { Diagnostic } from '../registry/model';

/** Runtime-provided modules (`node:*`, `bun:*` and the bare `bun` module) need no registry or manifest entry. */
export function isRuntimeBuiltin(specifier: string): boolean {
  return specifier === 'bun' || specifier.startsWith('node:') || specifier.startsWith('bun:');
}
function importTypeSpecifier(node: ts.Node): string | undefined {
  if (!ts.isImportTypeNode(node) || !ts.isLiteralTypeNode(node.argument)) return undefined;
  return ts.isStringLiteralLike(node.argument.literal) ? node.argument.literal.text : undefined;
}
function importEqualsSpecifier(node: ts.Node): string | undefined {
  if (!ts.isImportEqualsDeclaration(node) || !ts.isExternalModuleReference(node.moduleReference))
    return undefined;
  const expression = node.moduleReference.expression;
  return expression && ts.isStringLiteralLike(expression) ? expression.text : undefined;
}
function declarationSpecifier(node: ts.Node): string | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    return node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)
      ? node.moduleSpecifier.text
      : undefined;
  return importEqualsSpecifier(node) ?? importTypeSpecifier(node);
}
function callSpecifier(
  node: ts.Node,
  source: ts.SourceFile,
  root: string,
  diagnostics: Diagnostic[],
): string | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
  const requireCall = ts.isIdentifier(node.expression) && node.expression.text === 'require';
  if (!dynamic && !requireCall) return undefined;
  const specifier = node.arguments[0];
  if (specifier && ts.isStringLiteralLike(specifier)) return specifier.text;
  diagnostics.push({
    ruleId: 'DEPS-001',
    path: path.relative(root, source.fileName).split(path.sep).join('/'),
    line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
    message: `Non-literal ${dynamic ? 'dynamic imports' : 'require calls'} are forbidden.`,
  });
  return undefined;
}
export function imports(source: ts.SourceFile, root: string, diagnostics: Diagnostic[]): string[] {
  const result: string[] = [];
  const visit = (node: ts.Node): void => {
    const specifier = declarationSpecifier(node) ?? callSpecifier(node, source, root, diagnostics);
    if (specifier !== undefined) result.push(specifier);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
}
