import type { JsonValue } from '../../../protocols/contracts/json-schema';
import type {
  PortableHttpContract,
  PortableHttpOperation,
} from '../../../protocols/contracts/http';
import { bundleSchemas } from '../../schemas/json-schema';
import { operationInterface, schemaTypes, withoutAnnotations } from './service-types';
import { decodeContract } from './portable';

type Definitions = Readonly<Record<string, JsonValue>>;
type Names = ReadonlyMap<string, string>;

const locations = [
  ['path', 'path'],
  ['query', 'query'],
  ['header', 'headers'],
] as const;

/**
 * Where the module takes its validators from: the one place that names their owner. The module is
 * plain JavaScript, so that consumers run it as it is, without a compiler of their own.
 */
const validators = `const { schema, parameters } = http.jsonSchemas(definitions);

function optional(inner) {
  const validate = (value) => (value === undefined ? { value } : inner['~standard'].validate(value));
  return { '~standard': { version: 1, vendor: 'tinfra', validate } };
}
`;

const standardType = `type Result<T> = { readonly value: T } | { readonly issues: readonly { readonly message: string }[] };
type Schema<T> = { readonly '~standard': { readonly version: 1; readonly vendor: string; readonly types?: { readonly input: T; readonly output: T }; readonly validate: (value: unknown) => Result<T> | Promise<Result<T>> } };`;

function schemaName(names: Names, id: string): string {
  const name = names.get(id);
  if (name === undefined) throw new Error(`Unknown schema: ${id}`);
  return JSON.stringify(name);
}

/** The parts of the input of one operation that it takes, with what validates and types each. */
function inputs(operation: PortableHttpOperation, names: Names) {
  const parts: { key: string; required: boolean; validator: string }[] = [];
  for (const [location, key] of locations) {
    const found = operation.parameters.filter((item) => item.in === location);
    if (!found.length) continue;
    const entries = found.map(
      (item) => `[${JSON.stringify(item.name)}, ${schemaName(names, item.schema)}]`,
    );
    const required = found.filter((item) => item.required).map((item) => item.name);
    parts.push({
      key,
      required: required.length > 0,
      validator: `parameters([${entries.join(', ')}], ${JSON.stringify(required)})`,
    });
  }
  const body = operation.requestBody;
  if (body)
    parts.push({
      key: 'body',
      required: body.required,
      validator: `schema(${schemaName(names, body.schema)})`,
    });
  return parts;
}

function sortedResponses(operation: PortableHttpOperation) {
  if (!operation.responses.some((item) => item.status >= 200 && item.status < 300))
    throw new Error(`Operation ${operation.id} has no success response`);
  return operation.responses.toSorted((a, b) => a.status - b.status);
}

function operationCode(operation: PortableHttpOperation, names: Names): string {
  const parts = inputs(operation, names).map(
    ({ key, required, validator }) => `${key}: ${required ? validator : `optional(${validator})`}`,
  );
  const responses = sortedResponses(operation).map(
    ({ status, schema }) =>
      `${status}: ${schema === undefined ? 'undefined' : `schema(${schemaName(names, schema)})`}`,
  );
  const input = parts.length ? `input: { ${parts.join(', ')} }, ` : '';
  return `  [${JSON.stringify(operation.id)}]: { method: ${JSON.stringify(operation.method)}, path: ${JSON.stringify(operation.path)}, ${input}responses: { ${responses.join(', ')} } },`;
}

function operationDeclaration(
  operation: PortableHttpOperation,
  names: Names,
  scope: string,
): string {
  const type = (key: string) => `${scope}.GeneratedTypes['${key}']`;
  const parts = inputs(operation, names).map(
    ({ key, required }) => `readonly ${key}: Schema<${type(key)}${required ? '' : ' | undefined'}>`,
  );
  const responses = sortedResponses(operation).map(
    ({ status, schema }) =>
      `readonly ${status}: ${schema === undefined ? 'undefined' : `Schema<${type(`r${status}`)}>`}`,
  );
  const input = parts.length ? `readonly input: { ${parts.join('; ')} }; ` : '';
  return `  /** ${operation.method} ${operation.path} */\n  readonly ${JSON.stringify(operation.id)}: { readonly method: ${JSON.stringify(operation.method)}; readonly path: ${JSON.stringify(operation.path)}; ${input}readonly responses: { ${responses.join('; ')} } };`;
}

/** One definition per line: reviewable and much smaller than indented. */
function definitionsCode(definitions: Definitions): string {
  const lines = Object.entries(definitions).map(
    ([key, schema]) => `  ${JSON.stringify(key)}: ${JSON.stringify(withoutAnnotations(schema))},`,
  );
  // A literal `__proto__` key would set the prototype instead of naming a property.
  return `const definitions = {\n${lines.join('\n')}\n};\n`.replaceAll(
    '"__proto__":',
    '["__proto__"]:',
  );
}

async function declarationText(
  operations: PortableHttpContract['operations'],
  bundle: { readonly definitions: Definitions; readonly names: Names },
): Promise<string> {
  const scopes = [
    `declare namespace TinfraSchemas {\n${await schemaTypes(bundle.definitions)}\n}`,
    ...operations.map(
      (operation, index) =>
        `declare namespace TinfraOperation${index} {\n${operationInterface(operation, bundle.names, 'TinfraSchemas')}\n}`,
    ),
  ];
  const members = operations.map((operation, index) =>
    operationDeclaration(operation, bundle.names, `TinfraOperation${index}`),
  );
  return `${standardType}\n${scopes.join('\n')}\nexport declare const contract: {\n${members.join('\n')}\n};\n`;
}

const byId = (left: { id: string }, right: { id: string }) =>
  left.id < right.id ? -1 : left.id > right.id ? 1 : 0;

/**
 * Generate the public contract module of a bound service: an ES module that exports `contract`,
 * ready for `http.client` and `http.bind`, and its declarations.
 *
 * @param name - Binding name used in the generated header and errors.
 * @param contract - Discovered portable HTTP contract.
 * @returns The text of `<name>.mjs` and of `<name>.d.mts`.
 * @throws If the contract cannot be represented by a generated client.
 * @example
 * ```ts
 * const { module, declarations } = await generateServiceContract('api', portableContract);
 * ```
 */
export async function generateServiceContract(
  name: string,
  contract: PortableHttpContract,
): Promise<{ readonly module: string; readonly declarations: string }> {
  try {
    const decoded = decodeContract(contract, true);
    const operations = decoded.operations.toSorted(byId);
    const { schema, names } = bundleSchemas(decoded.schemas.toSorted(byId));
    const header = `// Generated by tinfra for ${JSON.stringify(name)}; do not edit.\n`;
    const code = operations.map((operation) => operationCode(operation, names)).join('\n');
    const identity = `export const format = 1;\nexport const binding = ${JSON.stringify(name)};\n`;
    const types = await declarationText(operations, { definitions: schema.$defs, names });
    return {
      module: `${header}import { http } from 'tinfra/protocols';\n\n${identity}\n${definitionsCode(schema.$defs)}${validators}\nexport const contract = http.define({\n${code}\n});\n\nexport default { format, binding, contract };\n`,
      declarations: `${header}export declare const format: 1;\nexport declare const binding: ${JSON.stringify(name)};\n${types}`,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to generate contract for binding ${JSON.stringify(name)}: ${reason}`, {
      cause: error,
    });
  }
}
