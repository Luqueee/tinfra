import { Schema } from 'effect';
import { validateHttpOperations } from '../../../protocols/contracts/assembly';
import type { PortableHttpContract } from '../../../protocols/contracts/http';

const source = Schema.Struct({ id: Schema.String, sha256: Schema.String });
const schema = Schema.Struct({
  id: Schema.String,
  source: Schema.String,
  pointer: Schema.String,
  schema: Schema.Json,
});
const parameter = Schema.Struct({
  name: Schema.String,
  in: Schema.Literals(['path', 'query', 'header']),
  required: Schema.Boolean,
  schema: Schema.String,
  style: Schema.optionalKey(Schema.Literal('form')),
  explode: Schema.optionalKey(Schema.Literal(true)),
});
const response = Schema.Struct({
  status: Schema.Number,
  schema: Schema.optionalKey(Schema.String),
});
const operation = Schema.Struct({
  id: Schema.String,
  method: Schema.Literals(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  path: Schema.String,
  parameters: Schema.Array(parameter),
  requestBody: Schema.optionalKey(
    Schema.Struct({ required: Schema.Boolean, schema: Schema.String }),
  ),
  responses: Schema.Array(response),
  source: Schema.String,
  pointer: Schema.String,
});
const contract = Schema.Struct({
  version: Schema.Literal(1),
  protocol: Schema.Literal('http'),
  sources: Schema.Array(source),
  schemas: Schema.Array(schema),
  operations: Schema.Array(operation),
});
const decode = Schema.decodeUnknownSync(contract, { onExcessProperty: 'error' });

function validateProjectOperationShapes(input: unknown): void {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('operations' in input) ||
    !Array.isArray(input.operations)
  )
    return;
  for (const candidate of input.operations as readonly unknown[])
    validateProjectOperationShape(candidate);
}

function validateProjectOperationShape(candidate: unknown): void {
  try {
    Schema.decodeUnknownSync(operation, { onExcessProperty: 'error' })(candidate);
  } catch {
    const id: unknown =
      typeof candidate === 'object' && candidate !== null && 'id' in candidate
        ? candidate.id
        : undefined;
    throw new Error(
      `Unsupported project client operation: ${typeof id === 'string' ? id : 'unknown'}`,
    );
  }
}

function validateOperationSchemas(
  entry: PortableHttpContract['operations'][number],
  schemas: ReadonlyMap<string, unknown>,
  projectClients: boolean,
): void {
  try {
    for (const param of entry.parameters) validateParameterSchema(param, schemas);
  } catch (error) {
    if (!projectClients) throw error;
    throw new Error(`Unsupported parameter schema in operation: ${entry.id}`, { cause: error });
  }
}

export function decodeContract(input: unknown, projectClients = false): PortableHttpContract {
  if (projectClients) validateProjectOperationShapes(input);
  const value = decode(input);
  const sourceIds = new Set(value.sources.map((item) => item.id));
  const schemaIds = new Set(value.schemas.map((item) => item.id));
  if (sourceIds.size !== value.sources.length || schemaIds.size !== value.schemas.length)
    throw new Error('Duplicate source or schema identity');
  validateProvenance(value, sourceIds);
  validateOperations(value.operations, schemaIds, sourceIds, projectClients);
  const schemas = new Map(value.schemas.map((item) => [item.id, item.schema]));
  for (const entry of value.operations) validateOperationSchemas(entry, schemas, projectClients);
  return value;
}

function validateProvenance(value: PortableHttpContract, sourceIds: ReadonlySet<string>): void {
  for (const item of value.sources)
    if (!/^root\d+\/.+/.test(item.id) || !/^[a-f0-9]{64}$/.test(item.sha256))
      throw new Error(`Invalid source: ${item.id}`);
  for (const item of value.schemas)
    if (!sourceIds.has(item.source) || item.id !== `${item.source}#${item.pointer}`)
      throw new Error(`Invalid schema provenance: ${item.id}`);
}

function validateParameterSchema(
  param: PortableHttpContract['operations'][number]['parameters'][number],
  schemas: ReadonlyMap<string, unknown>,
): void {
  const seen = new Set<string>();
  let current: unknown = schemas.get(param.schema);
  let arrays = param.in === 'query';
  for (;;) {
    const object = parameterSchemaObject(current, param.schema);
    const ref = '$ref' in object && typeof object.$ref === 'string' ? object.$ref : undefined;
    if (ref !== undefined) {
      if (seen.has(ref)) throw new Error(`Cyclic parameter schema: ${param.schema}`);
      seen.add(ref);
      current = schemas.get(ref);
      continue;
    }
    if (isScalarSchema(object)) return;
    if (arrays && isArraySchema(object)) {
      arrays = false;
      current = object.items;
      continue;
    }
    throw new Error(`Unsupported parameter schema: ${param.schema}`);
  }
}

function parameterSchemaObject(value: unknown, id: string): object {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`Unsupported parameter schema: ${id}`);
  return value;
}

function isScalarSchema(value: object): boolean {
  return (
    'type' in value &&
    typeof value.type === 'string' &&
    ['string', 'number', 'integer', 'boolean'].includes(value.type)
  );
}

function isArraySchema(value: object): value is { readonly items: unknown } {
  return 'type' in value && value.type === 'array' && 'items' in value;
}

const projectPath =
  /^\/(?:(?:[A-Za-z0-9_-]+|\{[A-Za-z_][A-Za-z0-9_]*\})(?:\/(?:[A-Za-z0-9_-]+|\{[A-Za-z_][A-Za-z0-9_]*\}))*\/?)?$/;

function validateOperations(
  operations: PortableHttpContract['operations'],
  schemaIds: ReadonlySet<string>,
  sourceIds: ReadonlySet<string>,
  projectClients: boolean,
): void {
  validateHttpOperations(operations, { strict: projectClients });
  for (const item of operations) {
    if (
      !sourceIds.has(item.source) ||
      (projectClients ? item.id.length === 0 : !/^[A-Za-z_$][\w$]*$/.test(item.id))
    )
      throw new Error(`Invalid operation: ${item.id}`);
    if (projectClients && !projectPath.test(item.path))
      throw new Error(`Unsupported path in operation: ${item.id}`);
    validateSchemaReferences(item, schemaIds);
  }
}

function validateSchemaReferences(
  item: PortableHttpContract['operations'][number],
  schemaIds: ReadonlySet<string>,
): void {
  if (item.parameters.some((entry) => !schemaIds.has(entry.schema)))
    throw new Error(`Unknown parameter schema: ${item.id}`);
  if (item.requestBody && !schemaIds.has(item.requestBody.schema))
    throw new Error(`Unknown request body schema: ${item.id}`);
  if (item.responses.some((entry) => entry.schema !== undefined && !schemaIds.has(entry.schema)))
    throw new Error(`Unknown response schema: ${item.id}`);
}
