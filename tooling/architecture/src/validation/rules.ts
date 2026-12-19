import path from 'node:path';
import { readText } from './registry/files';
import ts from 'typescript';
import type { Diagnostic, Policy } from './registry/model';
import { barrelDiagnostics } from './dependencies/exports';
import { isDocumentedTypeExpectation } from './dependencies/type-expectation';

const relative = (root: string, file: string): string =>
  path.relative(root, file).split(path.sep).join('/');
type FunctionBody =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration
  | ts.ConstructorDeclaration
  | ts.GetAccessorDeclaration
  | ts.SetAccessorDeclaration;
function functionNodes(source: ts.SourceFile): FunctionBody[] {
  const result: FunctionBody[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    )
      result.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
}
function complexity(node: ts.Node): number {
  let score = 1;
  const visit = (child: ts.Node): void => {
    if (ts.isFunctionLike(child) && child !== node) return;
    if (
      [
        ts.SyntaxKind.IfStatement,
        ts.SyntaxKind.ConditionalExpression,
        ts.SyntaxKind.ForStatement,
        ts.SyntaxKind.ForInStatement,
        ts.SyntaxKind.ForOfStatement,
        ts.SyntaxKind.WhileStatement,
        ts.SyntaxKind.DoStatement,
        ts.SyntaxKind.CatchClause,
        ts.SyntaxKind.CaseClause,
      ].includes(child.kind)
    )
      score++;
    if (
      ts.isBinaryExpression(child) &&
      [
        ts.SyntaxKind.AmpersandAmpersandToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
      ].includes(child.operatorToken.kind)
    )
      score++;
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  return score;
}
function maxNesting(node: ts.Node, depth = 0): number {
  const nested =
    ts.isIfStatement(node) ||
    ts.isIterationStatement(node, false) ||
    ts.isSwitchStatement(node) ||
    ts.isTryStatement(node) ||
    ts.isCatchClause(node);
  const current = depth + Number(nested);
  return node
    .getChildren()
    .reduce((maximum, child) => Math.max(maximum, maxNesting(child, current)), current);
}
export function suppressionDiagnostics(source: ts.SourceFile, root: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    source.text,
  );
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
    if (
      ![ts.SyntaxKind.SingleLineCommentTrivia, ts.SyntaxKind.MultiLineCommentTrivia].includes(
        scanner.getToken(),
      )
    )
      continue;
    const comment = scanner.getTokenText();
    if (isDocumentedTypeExpectation(source, root, comment)) continue;
    if (!/(?:eslint|oxlint|tslint)-disable|@ts-(?:ignore|nocheck|expect-error)/.test(comment))
      continue;
    const point = source.getLineAndCharacterOfPosition(scanner.getTokenPos());
    diagnostics.push({
      ruleId: 'POLICY-001',
      path: relative(root, source.fileName),
      line: point.line + 1,
      column: point.character + 1,
      message: 'Suppression directives require an exact reviewed exception.',
    });
  }
  return diagnostics;
}
function nonblankBodyLines(node: FunctionBody, source: ts.SourceFile): number {
  if (!node.body) return 0;
  return source.text
    .slice(node.body.getStart(source), node.body.getEnd())
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0).length;
}

function checkFunction(
  node: FunctionBody,
  source: ts.SourceFile,
  root: string,
  policy: Policy,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const point = source.getLineAndCharacterOfPosition(node.getStart(source));
  const add = (ruleId: string, expected: number, actual: number, message: string): void => {
    if (actual > expected)
      diagnostics.push({
        ruleId,
        path: relative(root, source.fileName),
        line: point.line + 1,
        column: point.character + 1,
        expected: `<= ${expected}`,
        actual: String(actual),
        message,
      });
  };
  add(
    'SIZE-005',
    policy.production.maxParameters,
    node.parameters.length,
    'Function has too many parameters.',
  );
  add(
    'SIZE-003',
    policy.production.maxComplexity,
    complexity(node),
    'Function complexity exceeds the configured limit.',
  );
  add(
    'SIZE-004',
    policy.production.maxNesting,
    maxNesting(node),
    'Function nesting exceeds the configured limit.',
  );
  add(
    'SIZE-002',
    policy.production.maxFunctionLines,
    nonblankBodyLines(node, source),
    'Function exceeds the configured nonblank-line limit.',
  );
  return diagnostics;
}
export async function sourceDiagnostics(
  file: string,
  root: string,
  policy: Policy,
): Promise<Diagnostic[]> {
  const text = await readText(file);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
  const diagnostics = barrelDiagnostics(source, root);
  if (lines > policy.production.maxFileLines)
    diagnostics.push({
      ruleId: 'SIZE-001',
      path: relative(root, file),
      expected: `<= ${policy.production.maxFileLines}`,
      actual: String(lines),
      message: 'Source exceeds the configured nonblank-line limit.',
    });
  for (const node of functionNodes(source))
    diagnostics.push(...checkFunction(node, source, root, policy));
  return diagnostics;
}
