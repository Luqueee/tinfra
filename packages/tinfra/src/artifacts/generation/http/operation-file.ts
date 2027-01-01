import { dirname, relative } from 'node:path';
import type { compile as compileType } from 'json-schema-to-typescript';
import type { JsonValue } from '../../../protocols/contracts/json-schema';
import type { PortableHttpOperation } from '../../../protocols/contracts/http';

function relativeImport(from: string, to: string): string {
  const path = relative(dirname(from), to).replaceAll('\\', '/').replace(/\.ts$/, '');
  return path.startsWith('.') ? path : `./${path}`;
}

function schemaRef(names: ReadonlyMap<string, string>, id: string): { readonly $ref: string } {
  const name = names.get(id);
  if (name === undefined) throw new Error(`Unknown schema: ${id}`);
  return { $ref: `#/$defs/${name}` };
}

function definitionsForOperation(
  operation: PortableHttpOperation,
  names: ReadonlyMap<string, string>,
): Record<string, JsonValue> {
  const definitions: Record<string, JsonValue> = {};
  for (const [location, key] of [
    ['path', 'path'],
    ['query', 'query'],
    ['header', 'headers'],
  ] as const) {
    const parameters = operation.parameters.filter((item) => item.in === location);
    if (!parameters.length) continue;
    definitions[key] = {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(
        parameters.map((item) => [item.name, schemaRef(names, item.schema)]),
      ),
      required: parameters.filter((item) => item.required).map((item) => item.name),
    };
  }
  return definitions;
}

export async function operationTypes(
  operation: PortableHttpOperation,
  names: ReadonlyMap<string, string>,
  definitions: Readonly<Record<string, JsonValue>>,
): Promise<string> {
  const operationDefinitions = definitionsForOperation(operation, names);
  const localDefinitions = { ...definitions, ...operationDefinitions };
  const properties: Record<string, Parameters<typeof compileType>[0]> = {};
  for (const key of ['path', 'query', 'headers'] as const)
    if (key in operationDefinitions) properties[key] = { $ref: `#/$defs/${key}` };
  if (operation.requestBody) properties.body = schemaRef(names, operation.requestBody.schema);
  for (const { status, schema } of operation.responses)
    if (schema !== undefined) properties[`r${status}`] = schemaRef(names, schema);
  const input: Parameters<typeof compileType>[0] = {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
    $defs: localDefinitions,
  };
  // The optional generator is needed only for HTTP type generation.
  const { compile } = await import('json-schema-to-typescript');
  return compile(input, 'GeneratedTypes', {
    bannerComment: '',
    format: false,
    additionalProperties: true,
    unknownAny: true,
    $refOptions: { resolve: { file: false, http: false } },
  });
}

export async function operationFile(
  operation: PortableHttpOperation,
  path: string,
  groupPath: string,
  bundle: {
    readonly names: ReadonlyMap<string, string>;
    readonly definitions: Readonly<Record<string, JsonValue>>;
  },
): Promise<string> {
  const { names, definitions } = bundle;
  const types = await operationTypes(operation, names, definitions);
  if (!operation.responses.some((item) => item.status >= 200 && item.status < 300))
    throw new Error(`Operation ${operation.id} has no success response`);
  const responses = operation.responses
    .map(({ status, schema }) =>
      schema === undefined
        ? `${status}: undefined`
        : `${status}: validator<GeneratedTypes['r${status}']>(${JSON.stringify(names.get(schema))})`,
    )
    .join(', ');
  const { input, groupImports, optionalImport } = operationInput(operation, names, path);
  const name = JSON.stringify(operation.id);
  return `import { http } from 'tinfra/protocols';\nimport type { HttpClientOptions } from 'tinfra/protocols';\nimport { ${groupImports} } from ${JSON.stringify(relativeImport(path, groupPath))};\n${optionalImport}${types}\nexport const contract = http.define({ [${name}]: { method: ${JSON.stringify(operation.method)}, path: ${JSON.stringify(operation.path)}, ${input}responses: { ${responses} } } });\nexport function createClient(options: HttpClientOptions) {\n  return http.client({ ...options, contract });\n}\n`;
}

function operationInput(
  operation: PortableHttpOperation,
  names: ReadonlyMap<string, string>,
  path: string,
) {
  const definitions = definitionsForOperation(operation, names);
  const locations = (['path', 'query', 'headers'] as const).filter((key) => key in definitions);
  const required = (key: 'path' | 'query' | 'headers') =>
    operation.parameters.some(
      (item) => item.in === (key === 'headers' ? 'header' : key) && item.required,
    );
  const validators = locations.map((key) => {
    const schema = `parameterValidator<GeneratedTypes[${JSON.stringify(key)}]>(${JSON.stringify(definitions[key])})`;
    return `${key}: ${required(key) ? schema : `optional(${schema})`}`;
  });
  if (operation.requestBody) {
    const body = `validator<GeneratedTypes['body']>(${JSON.stringify(names.get(operation.requestBody.schema))})`;
    validators.push(`body: ${operation.requestBody.required ? body : `optional(${body})`}`);
  }
  const optional =
    locations.some((key) => !required(key)) || operation.requestBody?.required === false;
  return {
    input: validators.length ? `input: { ${validators.join(', ')} }, ` : '',
    groupImports: locations.length ? 'validator, parameterValidator' : 'validator',
    optionalImport: optional
      ? `import { optional } from ${JSON.stringify(relativeImport(path, 'runtime.ts'))};\n`
      : '',
  };
}
