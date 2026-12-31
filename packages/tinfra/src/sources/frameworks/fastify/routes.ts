import ts from 'typescript';
import { declarationOf } from '../../ts/project';
import type { SourceProject } from '../../ts/project';
import { SourceError } from '../../core';
import { sourceError } from './model';
import type { FastifyRoute, FastifySourceOptions } from './model';
import { factory, topLevelConst } from './instance';

type Selection = FastifySourceOptions['operations'][number];
type Plugin = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

function fail(node: ts.Node, message: string): never {
  throw sourceError('invalid_route', node, message);
}

function propertyValue(property: ts.ObjectLiteralElementLike): {
  name: string;
  value: ts.Expression;
} {
  if (ts.isShorthandPropertyAssignment(property))
    return { name: property.name.text, value: property.name };
  if (
    ts.isMethodDeclaration(property) &&
    ts.isIdentifier(property.name) &&
    property.name.text === 'handler'
  )
    return { name: 'handler', value: property.name };
  if (
    !ts.isPropertyAssignment(property) ||
    !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
  )
    return fail(property, 'Expected literal options properties');
  return { name: property.name.text, value: property.initializer };
}
function properties(node: ts.ObjectLiteralExpression): Map<string, ts.Expression> {
  const result = new Map<string, ts.Expression>();
  for (const property of node.properties) {
    const { name, value } = propertyValue(property);
    if (result.has(name)) fail(property, `Duplicate option ${name}`);
    result.set(name, value);
  }
  return result;
}

function plugin(project: SourceProject, expression: ts.Expression): Plugin {
  if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) return expression;
  const declaration = declarationOf(project.checker, expression);
  if (declaration && ts.isFunctionDeclaration(declaration)) return declaration;
  if (
    declaration &&
    topLevelConst(declaration) &&
    declaration.initializer &&
    (ts.isArrowFunction(declaration.initializer) ||
      ts.isFunctionExpression(declaration.initializer))
  )
    return declaration.initializer;
  return fail(expression, 'Register requires a local static plugin');
}

function prefix(call: ts.CallExpression): string {
  if (call.arguments.length === 1) return '';
  const options = call.arguments[1];
  if (call.arguments.length !== 2 || !options || !ts.isObjectLiteralExpression(options))
    return fail(call, 'Register options must contain only a literal prefix');
  const values = properties(options);
  const value = values.get('prefix');
  if (values.size !== 1 || !value || !ts.isStringLiteral(value) || !value.text.startsWith('/'))
    return fail(options, 'Register prefix must be a literal starting with /');
  return value.text;
}

type Routed = { method: string; path: string; options?: ts.ObjectLiteralExpression };
function objectRoute(call: ts.CallExpression): Routed {
  const object = call.arguments[0];
  if (call.arguments.length !== 1 || !object || !ts.isObjectLiteralExpression(object))
    return fail(call, 'route requires a literal options object');
  const values = properties(object);
  const verb = values.get('method');
  const url = values.get('url');
  if (!verb || !ts.isStringLiteral(verb) || !url || !ts.isStringLiteral(url))
    return fail(call, 'route method and url must be single literals');
  return { method: verb.text.toUpperCase(), path: url.text, options: object };
}
function optionsObject(
  project: SourceProject,
  node: ts.Expression | undefined,
): ts.ObjectLiteralExpression | undefined {
  if (node && ts.isObjectLiteralExpression(node)) return node;
  const declaration =
    node && ts.isIdentifier(node) ? declarationOf(project.checker, node) : undefined;
  const init = declaration && topLevelConst(declaration) ? declaration.initializer : undefined;
  return init && ts.isObjectLiteralExpression(init) ? init : undefined;
}
function routeCall(project: SourceProject, call: ts.CallExpression, method: string): Routed {
  if (method === 'route') return objectRoute(call);
  const url = call.arguments[0];
  if (!url || !ts.isStringLiteral(url)) return fail(call, 'Route url must be a string literal');
  const options = optionsObject(project, call.arguments[1]);
  if (call.arguments.length > 3 || (call.arguments.length === 3 && !options))
    fail(call, 'Route options must be literal');
  return {
    method: method.toUpperCase(),
    path: url.text,
    ...(options ? { options } : {}),
  };
}

function validateOptions(route: FastifyRoute, name: string): void {
  if (!route.options) return;
  const allowed = name === 'route' ? ['schema', 'handler', 'method', 'url'] : ['schema', 'handler'];
  for (const [key] of properties(route.options))
    if (!allowed.includes(key)) fail(route.options, `Unsupported route option ${key}`);
}

type Scan = {
  readonly project: SourceProject;
  readonly selection: Selection;
  readonly matches: FastifyRoute[];
  readonly mount: string;
  readonly depth: number;
};

function register(scan: Scan, call: ts.CallExpression): void {
  const arg = call.arguments[0];
  if (!arg) fail(call, 'Missing plugin');
  const fn = plugin(scan.project, arg);
  const parameter = fn.parameters[0]?.name;
  if (!parameter || !ts.isIdentifier(parameter) || !fn.body)
    fail(fn, 'Plugin needs an instance parameter and body');
  walk({ ...scan, mount: scan.mount + prefix(call), depth: scan.depth + 1 }, fn.body, parameter);
}

function collect(scan: Scan, call: ts.CallExpression, name: string): void {
  const found = routeCall(scan.project, call, name);
  if (
    found.method !== (scan.selection.method ?? 'POST') ||
    scan.mount + found.path !== scan.selection.path
  )
    return;
  const route = { registration: call, ...(found.options ? { options: found.options } : {}) };
  validateOptions(route, name);
  scan.matches.push(route);
}

function instanceCall(scan: Scan, call: ts.CallExpression, name: string): void {
  if (name === 'register') return register(scan, call);
  if (['get', 'post', 'put', 'patch', 'delete', 'route'].includes(name))
    return collect(scan, call, name);
  if (!['listen', 'ready', 'close', 'log'].includes(name))
    fail(call, `Unsupported Fastify instance call ${name}`);
}

function conditional(node: ts.Node, body: ts.Node): boolean {
  for (let parent = node.parent; parent && parent !== body; parent = parent.parent) {
    if (
      ts.isFunctionLike(parent) ||
      ts.isIfStatement(parent) ||
      ts.isSwitchStatement(parent) ||
      ts.isIterationStatement(parent, false) ||
      ts.isTryStatement(parent) ||
      ts.isConditionalExpression(parent) ||
      ts.isBinaryExpression(parent)
    )
      return true;
  }
  return false;
}

function instanceReference(
  node: ts.Node,
  instance: ts.Identifier,
  scan: Scan,
  symbol: ts.Symbol | undefined,
): boolean {
  if (!ts.isIdentifier(node) || node === instance) return false;
  if (ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === 'log') return false;
  return scan.project.checker.getSymbolAtLocation(node) === symbol;
}

function walk(scan: Scan, body: ts.Node, instance: ts.Identifier): void {
  if (scan.depth > 8) fail(body, 'Plugin nesting exceeds limit');
  const symbol = scan.project.checker.getSymbolAtLocation(instance);
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      scan.project.checker.getSymbolAtLocation(node.expression.expression) === symbol
    ) {
      if (conditional(node, body)) fail(node, 'Conditional Fastify registration is unsupported');
      instanceCall(scan, node, node.expression.name.text);
      return;
    }
    if (instanceReference(node, instance, scan, symbol))
      fail(node, 'Unsupported use of Fastify instance');
    ts.forEachChild(node, visit);
  };
  visit(body);
}

export function selectRoute(project: SourceProject, selection: Selection): FastifyRoute {
  const matches: FastifyRoute[] = [];
  walk({ project, selection, matches, mount: '', depth: 0 }, project.entry, factory(project));
  if (matches.length !== 1)
    throw new SourceError(
      'fastify',
      'route_not_found',
      `${selection.method ?? 'POST'} ${selection.path}: expected exactly one route, found ${matches.length}`,
    );
  const match = matches[0];
  if (!match) throw new SourceError('fastify', 'route_not_found', 'No route');
  return match;
}
