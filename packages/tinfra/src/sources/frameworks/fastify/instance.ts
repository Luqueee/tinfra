import ts from 'typescript';
import type { SourceProject } from '../../ts/project';
import { SourceError } from '../../core';
import { sourceError } from './model';

export function topLevelConst(declaration: ts.Declaration): declaration is ts.VariableDeclaration {
  return (
    ts.isVariableDeclaration(declaration) &&
    ts.isVariableDeclarationList(declaration.parent) &&
    !!(declaration.parent.flags & ts.NodeFlags.Const) &&
    ts.isVariableStatement(declaration.parent.parent) &&
    ts.isSourceFile(declaration.parent.parent.parent)
  );
}
function requireFastify(call: ts.CallExpression): boolean {
  const arg = call.arguments[0];
  return call.arguments.length === 1 && !!arg && ts.isStringLiteral(arg) && arg.text === 'fastify';
}

function requireFastifyCall(project: SourceProject, expression: ts.Expression): boolean {
  return (
    ts.isCallExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === 'require' &&
    !project.checker.getSymbolAtLocation(expression.expression)?.declarations?.length &&
    requireFastify(expression)
  );
}

function commonJsFactory(project: SourceProject, declaration: ts.Declaration): boolean {
  return (
    topLevelConst(declaration) &&
    !!declaration.initializer &&
    requireFastifyCall(project, declaration.initializer)
  );
}
function importDeclaration(declaration: ts.Declaration): ts.ImportDeclaration | undefined {
  const parent = ts.isImportClause(declaration)
    ? declaration.parent
    : ts.isImportSpecifier(declaration) &&
        (declaration.propertyName?.text ?? declaration.name.text) === 'fastify'
      ? declaration.parent.parent.parent
      : undefined;
  return parent && ts.isImportDeclaration(parent) ? parent : undefined;
}
function importedFactory(project: SourceProject, expression: ts.Expression): boolean {
  if (ts.isCallExpression(expression)) return requireFastifyCall(project, expression);
  if (!ts.isIdentifier(expression)) return false;
  const declaration = project.checker.getSymbolAtLocation(expression)?.declarations?.[0];
  if (!declaration) return false;
  if (commonJsFactory(project, declaration)) return true;
  const imp = importDeclaration(declaration);
  return !!imp && ts.isStringLiteral(imp.moduleSpecifier) && imp.moduleSpecifier.text === 'fastify';
}
function loggerOption(property: ts.ObjectLiteralElementLike): boolean {
  if (!ts.isPropertyAssignment(property)) return false;
  if (
    !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ||
    property.name.text !== 'logger'
  )
    return false;
  return (
    property.initializer.kind === ts.SyntaxKind.TrueKeyword ||
    property.initializer.kind === ts.SyntaxKind.FalseKeyword
  );
}

function factoryOptions(call: ts.CallExpression): void {
  if (call.arguments.length > 1)
    throw sourceError('INVALID_ROUTE', call, 'Unsupported Fastify factory options');
  const options = call.arguments[0];
  if (!options) return;
  if (!ts.isObjectLiteralExpression(options))
    throw sourceError('INVALID_ROUTE', options, 'Fastify options must be literal');
  for (const property of options.properties) {
    if (!loggerOption(property))
      throw sourceError('INVALID_ROUTE', property, 'Unsupported Fastify option');
  }
  if (options.properties.length > 1)
    throw sourceError('INVALID_ROUTE', options, 'Duplicate Fastify option');
}
function factoryVariable(
  project: SourceProject,
  variable: ts.VariableDeclaration,
): ts.Identifier | undefined {
  const call = variable.initializer;
  if (
    !ts.isIdentifier(variable.name) ||
    !call ||
    !ts.isCallExpression(call) ||
    !importedFactory(project, call.expression)
  )
    return undefined;
  factoryOptions(call);
  return variable.name;
}
export function factory(project: SourceProject): ts.Identifier {
  let selected: ts.Identifier | undefined;
  for (const statement of project.entry.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !(statement.declarationList.flags & ts.NodeFlags.Const)
    )
      continue;
    for (const variable of statement.declarationList.declarations) {
      const instance = factoryVariable(project, variable);
      if (instance && selected)
        throw sourceError('INVALID_ROUTE', instance, 'Multiple Fastify instances are ambiguous');
      if (instance) selected = instance;
    }
  }
  if (selected) return selected;
  throw new SourceError(
    'fastify',
    'INVALID_SOURCE_ENTRY',
    'Could not find a top-level Fastify instance',
  );
}
