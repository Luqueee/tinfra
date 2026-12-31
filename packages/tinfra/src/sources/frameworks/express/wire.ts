import ts from 'typescript';
import type { JsonValue } from '../../../protocols/contracts/json-schema';
import { sourceError } from './errors';
import type { ExpressHandler, ExpressResponse, ExpressSchema, ExpressWire } from './model';
import { responseOf } from './responses';
import { readGuard } from './request/guards';
import type { Guard } from './request/guards';

type Binding = {
  readonly variable: string;
  readonly field: string;
  readonly node: ts.Node;
  readonly name: ts.Identifier;
  readonly location: 'body' | 'query';
};

function requestLocation(node: ts.Expression, request: string): 'body' | 'query' | undefined {
  if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression)) return undefined;
  if (node.expression.text !== request) return undefined;
  return node.name.text === 'body' || node.name.text === 'query' ? node.name.text : undefined;
}

function bindingOf(node: ts.VariableDeclaration, request: string): readonly Binding[] {
  const source = node.initializer;
  if (source && ts.isPropertyAccessExpression(source) && ts.isIdentifier(node.name)) {
    const location = requestLocation(source.expression, request);
    if (location)
      return [
        {
          variable: node.name.text,
          field: source.name.text,
          node: source,
          name: node.name,
          location,
        },
      ];
  }
  const location = source && requestLocation(source, request);
  if (location === 'query' && ts.isObjectBindingPattern(node.name)) {
    if (!node.name.elements.length)
      throw sourceError('unsupported_handler', node, 'Empty query destructuring is unsupported');
    return node.name.elements.map((element) => {
      if (
        element.dotDotDotToken ||
        element.initializer ||
        !ts.isIdentifier(element.name) ||
        (element.propertyName && !ts.isIdentifier(element.propertyName))
      )
        throw sourceError('unsupported_handler', element, 'Unsupported query destructuring');
      return {
        variable: element.name.text,
        field: element.propertyName?.text ?? element.name.text,
        node: element,
        name: element.name,
        location,
      };
    });
  }
  throw sourceError('unsupported_handler', node, 'Expected a constant bound to a request field');
}

function bodyOf(
  bindings: readonly Binding[],
  guards: ReadonlyMap<string, Guard>,
): ExpressSchema | undefined {
  const first = bindings[0];
  if (!first) return undefined;
  const fields = new Map<string, JsonValue>();
  for (const binding of bindings) {
    const guard = guards.get(binding.variable);
    if (!guard || guard.optional || guard.array)
      throw sourceError('body_schema_unknown', binding.node, `Cannot prove body.${binding.field}`);
    if (binding.field === '__proto__' || fields.has(binding.field))
      throw sourceError(
        'body_schema_unknown',
        binding.node,
        'Duplicate or unsupported request property',
      );
    fields.set(
      binding.field,
      guard.nonEmpty ? { type: 'string', minLength: 1 } : { type: 'string' },
    );
  }
  return {
    node: first.node,
    schema: {
      type: 'object',
      properties: Object.fromEntries(fields),
      required: [...fields.keys()],
    },
  };
}

function handlerParts(handler: ExpressHandler): {
  request: string;
  response: string;
  body: ts.ConciseBody;
} {
  const [request, response] = handler.parameters;
  const { body } = handler;
  if (
    handler.parameters.length !== 2 ||
    !request ||
    !response ||
    !ts.isIdentifier(request.name) ||
    !ts.isIdentifier(response.name) ||
    !body
  )
    throw sourceError(
      'unsupported_handler',
      handler,
      'Expected a handler with request and response parameters',
    );
  return { request: request.name.text, response: response.name.text, body };
}

function applyGuard(
  statement: ts.IfStatement,
  context: { response: string; checker: ts.TypeChecker },
  guards: Map<string, Guard>,
  responses: ExpressResponse[],
): void {
  if (statement.elseStatement)
    throw sourceError('unsupported_handler', statement, 'Else branches are unsupported');
  const rejection = responseOf(
    statement.thenStatement,
    context.response,
    new Set(
      [...guards].filter(([, guard]) => !guard.optional && !guard.array).map(([name]) => name),
    ),
    context.checker,
  );
  if (rejection.status < 400)
    throw sourceError('unsupported_handler', statement, 'Expected an early HTTP rejection');
  const guard = readGuard(statement.expression, context.checker);
  if (!guard)
    throw sourceError(
      'body_schema_unknown',
      statement.expression,
      'Cannot prove the request from this guard',
    );
  if (!guards.get(guard.variable)?.nonEmpty) guards.set(guard.variable, guard);
  responses.push(rejection);
}

function provenArgument(
  argument: ts.Expression,
  checker: ts.TypeChecker,
  bindings: readonly Binding[],
  guards: ReadonlyMap<string, Guard>,
): boolean {
  return (
    ts.isIdentifier(argument) &&
    guards.has(argument.text) &&
    !guards.get(argument.text)?.optional &&
    bindings.some(
      (binding) =>
        binding.variable === argument.text &&
        checker.getSymbolAtLocation(binding.name) === checker.getSymbolAtLocation(argument),
    )
  );
}

function importedFunction(checker: ts.TypeChecker, expression: ts.Identifier): boolean {
  const callee = checker.getSymbolAtLocation(expression);
  if (!callee?.declarations?.some(ts.isImportSpecifier)) return false;
  const target = checker.getAliasedSymbol(callee).valueDeclaration;
  return !!target && ts.isFunctionDeclaration(target);
}

function businessCall(
  statement: ts.Statement,
  checker: ts.TypeChecker,
  bindings: readonly Binding[],
  guards: ReadonlyMap<string, Guard>,
): boolean {
  if (!ts.isExpressionStatement(statement) || !ts.isAwaitExpression(statement.expression))
    return false;
  const call = statement.expression.expression;
  if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || !call.arguments.length)
    return false;
  if (!importedFunction(checker, call.expression)) return false;
  return call.arguments.every((argument) => provenArgument(argument, checker, bindings, guards));
}

function queryOf(
  bindings: readonly Binding[],
  guards: ReadonlyMap<string, Guard>,
): ExpressWire['query'] {
  const fields = new Set<string>();
  return bindings.map((binding) => {
    const guard = guards.get(binding.variable);
    if (!guard || fields.has(binding.field) || binding.field === '__proto__')
      throw sourceError(
        'query_schema_unknown',
        binding.node,
        `Cannot prove query.${binding.field}`,
      );
    fields.add(binding.field);
    return {
      name: binding.field,
      required: !guard.optional,
      array: !!guard.array,
      node: binding.node,
      schema: guard.array
        ? { type: 'array', items: { type: 'string' } }
        : guard.nonEmpty
          ? { type: 'string', minLength: 1 }
          : { type: 'string' },
    };
  });
}

export function analyzeWire(handler: ExpressHandler, checker: ts.TypeChecker): ExpressWire {
  const { request, response, body: handlerBody } = handlerParts(handler);
  if (!ts.isBlock(handlerBody))
    return { query: [], responses: [responseOf(handlerBody, response, new Set(), checker)] };
  const block = handlerBody;
  const terminal = block.statements.at(-1);
  if (!terminal) throw sourceError('unsupported_handler', block, 'Expected a final JSON response');
  const bindings: Binding[] = [];
  const guards = new Map<string, Guard>();
  const responses: ExpressResponse[] = [];
  for (const statement of block.statements.slice(0, -1)) {
    if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const) {
      bindings.push(
        ...statement.declarationList.declarations.flatMap((item) => bindingOf(item, request)),
      );
      continue;
    }
    if (ts.isIfStatement(statement)) {
      applyGuard(statement, { response, checker }, guards, responses);
      continue;
    }
    if (businessCall(statement, checker, bindings, guards)) continue;
    throw sourceError(
      'unsupported_handler',
      statement,
      'Unsupported statement before the final response',
    );
  }
  const bodyBindings = bindings.filter((binding) => binding.location === 'body');
  const body = bodyOf(bodyBindings, guards);
  const query = queryOf(
    bindings.filter((binding) => binding.location === 'query'),
    guards,
  );
  const proven = new Set(
    [...guards].filter(([, guard]) => !guard.optional && !guard.array).map(([name]) => name),
  );
  responses.push(responseOf(terminal, response, proven, checker));
  if (new Set(responses.map(({ status }) => status)).size !== responses.length)
    throw sourceError(
      'response_schema_unknown',
      handler,
      'Multiple responses have the same status',
    );
  return { ...(body ? { body } : {}), query, responses };
}
