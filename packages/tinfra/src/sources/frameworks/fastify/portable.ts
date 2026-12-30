import { relative } from 'node:path';
import { assembleHttpContract, ContractAssemblyError } from '../../../protocols/contracts/assembly';
import type {
  DiscoveredOperation,
  DiscoveredParameter,
  DiscoveredSchema,
} from '../../../protocols/contracts/assembly';
import type { JsonValue } from '../../../protocols/contracts/json-schema';
import type { PortableHttpContract } from '../../../protocols/contracts/http';
import { parseRoutePattern, sha256, SourceError } from '../../core';
import type ts from 'typescript';
import type { SourceProject } from '../../ts/project';
import { sourceError } from './model';
import type { FastifyRoute, FastifySourceOptions } from './model';
import { readRouteSchema } from './schema';
import type { FastifySchemaNode } from './schema';

function source(project: SourceProject, node: ts.Node): string {
  return relative(project.root, node.getSourceFile().fileName).replaceAll('\\', '/');
}

type ObjectValue = { readonly [key: string]: JsonValue };
function isObject(value: JsonValue): value is ObjectValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function object(value: JsonValue, node: ts.Node): ObjectValue {
  if (!isObject(value)) throw sourceError('INVALID_SCHEMA', node, 'Expected object schema');
  return value;
}

function fields(value: FastifySchemaNode): {
  properties: ObjectValue;
  required: readonly string[];
} {
  const schema = object(value.schema, value.node);
  if (schema.type !== 'object')
    throw sourceError('INVALID_SCHEMA', value.node, 'Parameter schema must have type object');
  const properties = schema.properties === undefined ? {} : object(schema.properties, value.node);
  const required = schema.required === undefined ? [] : schema.required;
  if (!Array.isArray(required))
    throw sourceError('INVALID_SCHEMA', value.node, 'Invalid required parameter list');
  const names: string[] = [];
  for (const item of required) {
    if (typeof item !== 'string' || !(item in properties))
      throw sourceError('INVALID_SCHEMA', value.node, 'Invalid required parameter list');
    names.push(item);
  }
  return { properties, required: names };
}

function scalar(value: JsonValue, node: ts.Node, array: boolean): void {
  const schema = object(value, node);
  if (array && schema.type === 'array' && schema.items !== undefined)
    return scalar(schema.items, node, false);
  if (!['string', 'integer', 'number', 'boolean'].some((type) => type === schema.type))
    throw sourceError('INVALID_SCHEMA', node, 'Parameter must be scalar or an array of scalars');
}

type Selection = FastifySourceOptions['operations'][number];
type Parameter = DiscoveredParameter;
type Add = (value: JsonValue, node: ts.Node, suffix: string) => DiscoveredSchema;

function pathParameters(
  names: readonly string[],
  spec: FastifySchemaNode | undefined,
  node: ts.Node,
  add: Add,
): Parameter[] {
  const params = spec ? fields(spec) : { properties: {}, required: [] };
  for (const name of Object.keys(params.properties))
    if (!names.includes(name))
      throw sourceError('INVALID_SCHEMA', node, `Unknown path parameter ${name}`);
  return names.map((name, index) => {
    const value = params.properties[name] ?? { type: 'string' };
    scalar(value, spec?.node ?? node, false);
    return {
      name,
      in: 'path',
      required: true,
      ...add(value, spec?.node ?? node, `path/${index}`),
    };
  });
}

function otherParameters(
  location: 'query' | 'header',
  spec: FastifySchemaNode | undefined,
  add: Add,
): Parameter[] {
  if (!spec) return [];
  const entries = fields(spec);
  const names = new Set<string>();
  return Object.entries(entries.properties).map(([name, value]) => {
    scalar(value, spec.node, location === 'query');
    const definition = object(value, spec.node);
    const normalized = location === 'header' ? name.toLowerCase() : name;
    if (!/^[A-Za-z0-9_-]+$/.test(name))
      throw sourceError(
        'INVALID_SCHEMA',
        spec.node,
        `Unsupported ${location} parameter name ${name}`,
      );
    if (names.has(normalized))
      throw sourceError(
        'INVALID_SCHEMA',
        spec.node,
        `Duplicate ${location} parameter ${normalized}`,
      );
    names.add(normalized);
    if (
      location === 'header' &&
      (definition.type !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name))
    )
      throw sourceError('INVALID_SCHEMA', spec.node, `Invalid header ${name}`);
    return {
      name: normalized,
      in: location,
      required: entries.required.includes(name),
      ...add(value, spec.node, `${location}/${encodeURIComponent(name)}`),
      ...(definition.type === 'array' ? { style: 'form' as const, explode: true as const } : {}),
    };
  });
}

function operation(
  project: SourceProject,
  selection: Selection,
  route: FastifyRoute,
): DiscoveredOperation {
  const node = route.registration;
  const method = selection.method ?? 'POST';
  const fail = (at: ts.Node, message: string): never => {
    throw sourceError('INVALID_SCHEMA', at, `${method} ${selection.path}: ${message}`);
  };
  const wire = readRouteSchema(route.options, project.checker, fail);
  const pattern = parseRoutePattern(selection.path);
  if (!pattern) throw sourceError('INVALID_ROUTE', node, `Unsupported path ${selection.path}`);
  const add: Add = (value, at, suffix) => ({
    file: source(project, at),
    pointer: `/fastify/${node.getStart()}/${selection.id}/${suffix}`,
    schema: value,
  });
  const parameters = [
    ...pathParameters(pattern.params, wire.params, node, add),
    ...otherParameters('query', wire.querystring, add),
    ...otherParameters('header', wire.headers, add),
  ];
  if (wire.body && (method === 'GET' || method === 'DELETE'))
    fail(wire.body.node, 'Body is not allowed for this method');
  if (!wire.responses.some((response) => response.status >= 200 && response.status < 300))
    fail(node, 'At least one 2xx response is required');
  const body = wire.body ? add(wire.body.schema, wire.body.node, 'body') : undefined;
  const responses = wire.responses.map((response) => ({
    status: response.status,
    ...add(response.schema, response.node, `response/${response.status}`),
  }));
  return {
    id: selection.id,
    method,
    path: pattern.template,
    parameters,
    ...(body ? { body } : {}),
    responses,
    file: source(project, node),
    pointer: `/fastify/${node.getStart()}`,
  };
}

export function portable(
  project: SourceProject,
  selections: readonly { selection: Selection; route: FastifyRoute }[],
): PortableHttpContract {
  try {
    return assembleHttpContract({
      sources: project.files.map((file) => ({
        file: source(project, file),
        sha256: sha256(file.text),
      })),
      operations: selections.map(({ selection, route }) => operation(project, selection, route)),
    });
  } catch (error) {
    if (error instanceof ContractAssemblyError)
      throw new SourceError('fastify', 'INVALID_SCHEMA', error.message, { cause: error });
    throw error;
  }
}
