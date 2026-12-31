import ts from 'typescript';
import type { JsonValue } from '../../../protocols/contracts/json-schema';
import { sourceError } from './errors';
import type { ExpressResponse } from './model';

function returnValue(statement: ts.Statement | ts.Expression): ts.Expression {
  if (ts.isExpression(statement)) return statement;
  const single =
    ts.isBlock(statement) && statement.statements.length === 1
      ? (statement.statements[0] ?? statement)
      : statement;
  if (!ts.isReturnStatement(single) || !single.expression)
    throw sourceError(
      'response_schema_unknown',
      statement,
      'Expected a direct return of a response',
    );
  return single.expression;
}

function methodCall(
  node: ts.Node,
  method: string,
): { readonly call: ts.CallExpression; readonly receiver: ts.Expression } {
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === method
  )
    return { call: node, receiver: node.expression.expression };
  throw sourceError(
    'response_schema_unknown',
    node,
    `Expected res.status(...).json(...) (${method})`,
  );
}

function numericStatus(call: ts.CallExpression): number {
  const arg = call.arguments[0];
  const status = arg && ts.isNumericLiteral(arg) ? Number(arg.text) : 0;
  if (
    call.arguments.length !== 1 ||
    !Number.isInteger(status) ||
    status < 200 ||
    status > 599 ||
    [204, 205, 304].includes(status)
  )
    throw sourceError(
      'response_schema_unknown',
      call,
      'Expected an explicit status with a JSON body',
    );
  return status;
}

function dateNow(node: ts.Expression, checker: ts.TypeChecker): boolean {
  if (
    !ts.isCallExpression(node) ||
    node.arguments.length !== 0 ||
    !ts.isPropertyAccessExpression(node.expression) ||
    node.expression.name.text !== 'now'
  )
    return false;
  const receiver = node.expression.expression;
  return (
    ts.isIdentifier(receiver) && receiver.text === 'Date' && !checker.getSymbolAtLocation(receiver)
  );
}

function primitive(node: ts.Expression, checker: ts.TypeChecker): JsonValue {
  if (ts.isStringLiteral(node)) return { type: 'string' };
  if (ts.isNumericLiteral(node)) return { type: 'number' };
  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
    return { type: 'boolean' };
  if (dateNow(node, checker)) return { type: 'number' };
  throw sourceError('response_schema_unknown', node, 'Expected a literal JSON primitive');
}

function propertySchema(
  property: ts.ObjectLiteralElementLike,
  proven: ReadonlySet<string>,
  checker: ts.TypeChecker,
): readonly [string, JsonValue] {
  if (ts.isShorthandPropertyAssignment(property) && proven.has(property.name.text))
    return [property.name.text, { type: 'string' }];
  if (
    ts.isPropertyAssignment(property) &&
    (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
  )
    return [property.name.text, primitive(property.initializer, checker)];
  throw sourceError(
    'response_schema_unknown',
    property,
    'Could not prove the response property schema',
  );
}

function responseStatus(receiver: ts.Expression, response: string): number {
  const status = ts.isIdentifier(receiver) ? undefined : methodCall(receiver, 'status');
  const target = status?.receiver ?? receiver;
  if (!ts.isIdentifier(target) || target.text !== response)
    throw sourceError('response_schema_unknown', target, 'Expected the handler response parameter');
  return status ? numericStatus(status.call) : 200;
}

function responseProperties(
  node: ts.ObjectLiteralExpression,
  proven: ReadonlySet<string>,
  checker: ts.TypeChecker,
): Record<string, JsonValue> {
  const properties = Object.fromEntries(
    node.properties.map((item) => propertySchema(item, proven, checker)),
  );
  if (
    Object.hasOwn(properties, '__proto__') ||
    Object.keys(properties).length !== node.properties.length
  )
    throw sourceError(
      'response_schema_unknown',
      node,
      'Duplicate or unsupported response property',
    );
  return properties;
}

export function responseOf(
  statement: ts.Statement | ts.Expression,
  response: string,
  proven: ReadonlySet<string>,
  checker: ts.TypeChecker,
): ExpressResponse {
  const json = methodCall(returnValue(statement), 'json');
  const status = responseStatus(json.receiver, response);
  const node = json.call.arguments[0];
  if (!node || json.call.arguments.length !== 1 || !ts.isObjectLiteralExpression(node))
    throw sourceError('response_schema_unknown', json.call, 'Expected an explicit JSON object');
  const properties = responseProperties(node, proven, checker);
  return {
    status,
    node,
    schema: { type: 'object', properties, required: Object.keys(properties) },
  };
}
