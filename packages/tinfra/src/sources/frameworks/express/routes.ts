import { parseRoutePattern, SourceError } from '../../core';
import ts from 'typescript';
import { sourceError } from './errors';
import type { ExpressHandler, ExpressProject, ExpressRoute } from './model';
import { declarationOf } from '../../ts/project';

type Router = {
  readonly app: boolean;
  readonly calls: RoutedCall[];
};
type RoutedCall = { readonly method: string; readonly call: ts.CallExpression };
type Routers = ReadonlyMap<ts.Declaration, Router>;

function topLevelConst(declaration: ts.Declaration): declaration is ts.VariableDeclaration {
  return (
    ts.isVariableDeclaration(declaration) &&
    ts.isVariableDeclarationList(declaration.parent) &&
    (declaration.parent.flags & ts.NodeFlags.Const) !== 0 &&
    ts.isVariableStatement(declaration.parent.parent) &&
    ts.isSourceFile(declaration.parent.parent.parent)
  );
}

function expressSpecifier(call: ts.CallExpression): boolean {
  const argument = call.arguments[0];
  return (
    call.arguments.length === 1 &&
    !!argument &&
    ts.isStringLiteral(argument) &&
    argument.text === 'express'
  );
}

function commonJsExpress(checker: ts.TypeChecker, declaration: ts.Declaration): boolean {
  if (!topLevelConst(declaration)) return false;
  const init = declaration.initializer;
  if (!init || !ts.isCallExpression(init) || !ts.isIdentifier(init.expression)) return false;
  return (
    init.expression.text === 'require' &&
    !checker.getSymbolAtLocation(init.expression)?.declarations?.length &&
    expressSpecifier(init)
  );
}

function importedExpress(
  checker: ts.TypeChecker,
  declaration: ts.Declaration,
): 'app' | 'router' | undefined {
  if (ts.isImportClause(declaration)) {
    const source = declaration.parent.moduleSpecifier;
    if (ts.isStringLiteral(source) && source.text === 'express') return 'app';
  }
  if (ts.isImportSpecifier(declaration)) {
    const source = declaration.parent.parent.parent.moduleSpecifier;
    const name = declaration.propertyName ?? declaration.name;
    if (ts.isStringLiteral(source) && source.text === 'express' && name.text === 'Router')
      return 'router';
  }
  if (commonJsExpress(checker, declaration)) return 'app';
  return undefined;
}

function factory(checker: ts.TypeChecker, callee: ts.Expression): 'app' | 'router' | undefined {
  if (ts.isPropertyAccessExpression(callee)) {
    return callee.name.text === 'Router' && factory(checker, callee.expression) === 'app'
      ? 'router'
      : undefined;
  }
  const declaration = checker.getSymbolAtLocation(callee)?.declarations?.[0];
  return declaration ? importedExpress(checker, declaration) : undefined;
}

function routerFor(
  project: ExpressProject,
  routers: Routers,
  target: ts.Expression | undefined,
): Router | undefined {
  const declaration = target && declarationOf(project.checker, target);
  return declaration ? routers.get(declaration) : undefined;
}

function variables(file: ts.SourceFile): readonly ts.VariableDeclaration[] {
  return file.statements
    .filter(ts.isVariableStatement)
    .flatMap((node) => [...node.declarationList.declarations]);
}

function findRouters(project: ExpressProject): Routers {
  const routers = new Map<ts.Declaration, Router>();
  for (const binding of project.files.flatMap(variables)) {
    const expression = binding.initializer;
    if (!expression || !ts.isCallExpression(expression) || expression.arguments.length !== 0)
      continue;
    const kind = factory(project.checker, expression.expression);
    if (kind) routers.set(binding, { app: kind === 'app', calls: [] });
  }
  return routers;
}

function attachCalls(project: ExpressProject, routers: Routers): void {
  for (const statement of project.files.flatMap((file) => [...file.statements])) {
    if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression))
      continue;
    const call = statement.expression;
    if (!ts.isPropertyAccessExpression(call.expression)) continue;
    const router = routerFor(project, routers, call.expression.expression);
    if (router) router.calls.push({ method: call.expression.name.text, call });
  }
}

function rootRouter(project: ExpressProject, routers: Routers): Router {
  const roots = [...routers].filter(
    ([binding, router]) => router.app && binding.getSourceFile() === project.entry,
  );
  const first = roots[0];
  if (!first || roots.length !== 1)
    throw new SourceError(
      'express',
      'UNRESOLVED_APP',
      'Expected one express() application in the entry',
    );
  return first[1];
}

function routePath(call: ts.CallExpression): string {
  const argument = call.arguments[0];
  if (
    !argument ||
    !ts.isStringLiteral(argument) ||
    !parseRoutePattern(argument.text, { trailingSlash: true })
  )
    throw sourceError('UNRESOLVED_ROUTE', call, 'Expected a supported literal route pattern');
  return argument.text.replace(/\/$/, '');
}

function handlerFor(project: ExpressProject, call: ts.CallExpression): ExpressHandler {
  const argument = call.arguments[1];
  if (!argument || call.arguments.length !== 2)
    throw sourceError('UNRESOLVED_HANDLER', call, 'Expected one handler without route middleware');
  if (ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) return argument;
  const declaration = declarationOf(project.checker, argument);
  if (declaration && ts.isFunctionDeclaration(declaration)) return declaration;
  throw sourceError('UNRESOLVED_HANDLER', argument, 'Could not resolve a function handler');
}

function jsonMiddleware(project: ExpressProject, call: ts.CallExpression): boolean {
  const argument = call.arguments[0];
  if (call.arguments.length !== 1 || !argument || !ts.isCallExpression(argument)) return false;
  const method = argument.expression;
  return (
    ts.isPropertyAccessExpression(method) &&
    method.name.text === 'json' &&
    argument.arguments.length === 0 &&
    factory(project.checker, method.expression) === 'app'
  );
}

function matchPost(
  project: ExpressProject,
  call: ts.CallExpression,
  jsonParser: boolean,
): ExpressRoute {
  const handler = handlerFor(project, call);
  if (handler.asteriskToken)
    throw sourceError('UNRESOLVED_HANDLER', call, 'Generator handlers are unsupported');
  return { registration: call, handler, jsonParser };
}

type Scan = {
  readonly project: ExpressProject;
  readonly routers: Routers;
  readonly method: string;
  readonly wanted: string;
  readonly active: Set<Router>;
  readonly matches: ExpressRoute[];
};

function mount(scan: Scan, call: ts.CallExpression, prefix: string, jsonParser: boolean): void {
  const mounted = `${prefix}${routePath(call).toLowerCase()}`;
  if (mounted && scan.wanted !== mounted && !scan.wanted.startsWith(`${mounted}/`)) return;
  const target = routerFor(scan.project, scan.routers, call.arguments[1]);
  if (!target || call.arguments.length !== 2 || scan.active.has(target))
    throw sourceError('UNRESOLVED_MOUNT', call, 'Expected a static mount of a different router');
  walk(scan, target, mounted, jsonParser);
}

const unsupportedCalls = new Set(['all', 'route', 'enable', 'set', 'param']);

function walk(scan: Scan, router: Router, prefix: string, jsonParser: boolean): void {
  scan.active.add(router);
  for (const { method, call } of router.calls) {
    if (method === scan.method) {
      const mounted = `${prefix}${routePath(call).toLowerCase()}` || '/';
      if (mounted === scan.wanted) scan.matches.push(matchPost(scan.project, call, jsonParser));
      continue;
    }
    if (method === 'use') {
      if (jsonMiddleware(scan.project, call)) jsonParser = true;
      else mount(scan, call, prefix, jsonParser);
      continue;
    }
    if (unsupportedCalls.has(method))
      throw sourceError('UNRESOLVED_ROUTE', call, `Unsupported Express call ${method}`);
  }
  scan.active.delete(router);
}

function scanMounted(
  project: ExpressProject,
  routers: Routers,
  selection: { readonly path: string; readonly method: string },
): readonly ExpressRoute[] {
  const scan: Scan = {
    project,
    routers,
    wanted: selection.path.toLowerCase(),
    method: selection.method.toLowerCase(),
    active: new Set(),
    matches: [],
  };
  walk(scan, rootRouter(project, routers), '', false);
  return scan.matches;
}

export function selectRoute(project: ExpressProject, path: string, method: string): ExpressRoute {
  if (!parseRoutePattern(path))
    throw new SourceError('express', 'UNRESOLVED_ROUTE', `Unsupported ${method} path: ${path}`);
  const routers = findRouters(project);
  attachCalls(project, routers);
  const matches = scanMounted(project, routers, { path, method });
  const route = matches[0];
  if (!route || matches.length !== 1)
    throw new SourceError(
      'express',
      'UNRESOLVED_ROUTE',
      `Expected one mounted ${method} ${path}, found ${matches.length}`,
    );
  return route;
}
