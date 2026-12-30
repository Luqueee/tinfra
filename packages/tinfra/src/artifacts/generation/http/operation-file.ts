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
  const response = operation.responses.find((item) => item.status >= 200 && item.status < 300);
  if (!response) throw new Error(`Operation ${operation.id} has no success response`);
  const value = (status: number, schema: string | undefined): string =>
    schema === undefined
      ? 'empty'
      : `validator<GeneratedTypes['r${status}']>(${JSON.stringify(names.get(schema))})`;
  const responses = operation.responses
    .map(
      (item) =>
        `${item.status}: ${item.schema === undefined ? 'undefined' : value(item.status, item.schema)}`,
    )
    .join(', ');
  const { input, args, passed, groupImports, optionalImport } = operationInput(
    operation,
    names,
    path,
  );
  const name = JSON.stringify(operation.id);
  const route = operation.path.replaceAll(/\{([A-Za-z0-9_]+)\}/g, ':$1');
  const emptyImport =
    response.schema === undefined
      ? `import { empty } from ${JSON.stringify(relativeImport(path, 'runtime.ts'))};\n`
      : '';
  return `import { createHttpClient } from 'tinfra';\nimport type { HttpClientOptions, HttpRequestOptions } from 'tinfra/protocols';\nimport { ${groupImports} } from ${JSON.stringify(relativeImport(path, groupPath))};\n${emptyImport}${optionalImport}${types}\nconst contract = { [${name}]: { method: ${JSON.stringify(operation.method)}, path: ${JSON.stringify(route)}, ${input} response: ${value(response.status, response.schema)}, responses: { ${responses} } } } as const;\nexport function createClient(options: Omit<HttpClientOptions, 'contract'>) {\n  const client = createHttpClient({ ...options, contract });\n  return { [${name}]: (${args}) => client.call(${name}, ${passed}), result: { [${name}]: (${args}) => client.result(${name}, ${passed}) }, raw: { [${name}]: (${args}) => client.raw(${name}, ${passed}) } };\n}\n`;
}

function operationInput(
  operation: PortableHttpOperation,
  names: ReadonlyMap<string, string>,
  path: string,
) {
  const locationDefinitions = definitionsForOperation(operation, names);
  const locations = (['path', 'query', 'headers'] as const).filter(
    (key) => key in locationDefinitions,
  );
  const legacy = legacyPathInput(operation, locations);
  const hasInput = locations.length > 0 || operation.requestBody !== undefined;
  const required = (key: 'path' | 'query' | 'headers') =>
    operation.parameters.some(
      (item) => item.in === (key === 'headers' ? 'header' : key) && item.required,
    );
  const inputRequired = locations.some(required) || operation.requestBody?.required === true;
  const context = { operation, locations, required, legacy, hasInput, inputRequired };
  const { input, args } = inputSignature(context, names, locationDefinitions);
  const passed = hasInput ? 'input, options' : 'options';
  const groupImports = locations.length ? 'validator, parameterValidator' : 'validator';
  const optionalImport = optionalInputImport(context, path);
  return { input, args, passed, groupImports, optionalImport };
}

function legacyPathInput(operation: PortableHttpOperation, locations: readonly string[]): boolean {
  return (
    operation.method === 'GET' &&
    locations.length === 1 &&
    locations[0] === 'path' &&
    operation.requestBody === undefined
  );
}

type InputContext = {
  readonly operation: PortableHttpOperation;
  readonly locations: readonly ('path' | 'query' | 'headers')[];
  readonly required: (key: 'path' | 'query' | 'headers') => boolean;
  readonly legacy: boolean;
  readonly hasInput: boolean;
  readonly inputRequired: boolean;
};

function optionalInputImport(
  { operation, locations, required, hasInput, inputRequired }: InputContext,
  path: string,
): string {
  return (hasInput && !inputRequired) ||
    locations.some((key) => !required(key)) ||
    operation.requestBody?.required === false
    ? `import { optional } from ${JSON.stringify(relativeImport(path, 'runtime.ts'))};\n`
    : '';
}

function inputSignature(
  context: InputContext,
  names: ReadonlyMap<string, string>,
  locationDefinitions: Record<string, JsonValue>,
) {
  const { operation, locations, required, legacy, hasInput } = context;
  const validators = locations.map(
    (key) =>
      `${key}: ${required(key) ? '' : 'optional('}parameterValidator<GeneratedTypes[${JSON.stringify(key)}]>(${JSON.stringify(locationDefinitions[key])})${required(key) ? '' : ')'}`,
  );
  if (operation.requestBody) {
    const body = `validator<GeneratedTypes['body']>(${JSON.stringify(names.get(operation.requestBody.schema))})`;
    validators.push(`body: ${operation.requestBody.required ? body : `optional(${body})`}`);
  }
  const input = legacy
    ? `params: parameterValidator<GeneratedTypes['path']>(${JSON.stringify(locationDefinitions.path)}),`
    : hasInput
      ? `input: { ${validators.join(', ')} },`
      : '';
  const args = inputArguments(context);
  return { input, args };
}

function inputArguments({
  operation,
  locations,
  required,
  legacy,
  hasInput,
  inputRequired,
}: InputContext): string {
  const fields = locations.map(
    (key) => `${key}${required(key) ? '' : '?'}: GeneratedTypes[${JSON.stringify(key)}]`,
  );
  if (operation.requestBody)
    fields.push(`body${operation.requestBody.required ? '' : '?'}: GeneratedTypes['body']`);
  return legacy
    ? `input: GeneratedTypes['path'], options?: HttpRequestOptions`
    : hasInput
      ? `input${inputRequired ? '' : '?'}: { ${fields.join('; ')} }, options?: HttpRequestOptions`
      : 'options?: HttpRequestOptions';
}
