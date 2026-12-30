import Ajv2020 from 'ajv/dist/2020.js';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { BodySpec, HeaderSpec, ManifestService } from './model';

const schemaId = 'https://tinfra.invalid/project-client';

export function validators(definitions: ManifestService['definitions']) {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  ajv.addSchema({ $id: schemaId, $defs: definitions });
  return (key: string, optional = false): StandardSchemaV1 => {
    if (!/^schema\d+$/.test(key) || !Object.hasOwn(definitions, key))
      throw new Error(`Unknown client schema: ${key}`);
    const validate = ajv.getSchema(`${schemaId}#/$defs/${key}`);
    if (!validate) throw new Error(`Cannot compile client schema: ${key}`);
    return {
      '~standard': {
        version: 1,
        vendor: 'tinfra',
        validate(value) {
          if ((optional && value === undefined) || validate(value)) return { value };
          return {
            issues: (validate.errors ?? []).map((issue) => ({
              message: `${issue.instancePath} ${issue.message ?? 'invalid'}`,
            })),
          };
        },
      },
    };
  };
}

const emptyBody: StandardSchemaV1 = {
  '~standard': {
    version: 1,
    vendor: 'tinfra',
    validate: (value) =>
      value === undefined ? { value } : { issues: [{ message: 'Unexpected request body' }] },
  },
};

export type ResolveValidator = (key: string, optional?: boolean) => StandardSchemaV1;
export function requestBody(
  body: BodySpec | undefined,
  resolve: ResolveValidator,
): StandardSchemaV1 {
  return body ? resolve(body.schema, !body.required) : emptyBody;
}

type ExpectedParameter = {
  readonly name: string;
  readonly required: boolean;
  readonly validator: StandardSchemaV1;
};

async function validateParameterObject(
  value: object,
  expected: ReadonlyMap<string, ExpectedParameter>,
) {
  for (const [name, item] of Object.entries(value)) {
    const parameter = expected.get(name);
    if (!parameter) return { issues: [{ message: `Unexpected parameter: ${name}` }] };
    if (item === undefined && !parameter.required) continue;
    const result = await parameter.validator['~standard'].validate(item);
    if (result.issues) return { issues: [{ message: `Invalid parameter: ${name}` }] };
  }
  for (const parameter of expected.values())
    if (parameter.required && !Object.hasOwn(value, parameter.name))
      return { issues: [{ message: `Missing parameter: ${parameter.name}` }] };
  return { value };
}

export function requestParameters(
  parameters: readonly {
    readonly name: string;
    readonly required: boolean;
    readonly schema: string;
  }[],
  resolve: ResolveValidator,
): StandardSchemaV1 {
  const expected = new Map(
    parameters.map((item) => [item.name, { ...item, validator: resolve(item.schema) }]),
  );
  if (expected.size !== parameters.length) throw new Error('Duplicate client parameter');
  return {
    '~standard': {
      version: 1,
      vendor: 'tinfra',
      async validate(value) {
        if (value === undefined && !parameters.some((item) => item.required)) return { value };
        if (typeof value !== 'object' || value === null || Array.isArray(value))
          return { issues: [{ message: 'Expected parameter object' }] };
        return validateParameterObject(value, expected);
      },
    },
  };
}

type ExpectedHeader = { name: string; required: boolean; schema: StandardSchemaV1 };

// validateHeaderItem aplica el esquema y rechaza valores inseguros para el transporte.
async function validateHeaderItem(header: ExpectedHeader, item: unknown) {
  if (item === undefined && !header.required) return { value: undefined };
  const result = await header.schema['~standard'].validate(item);
  if (result.issues || unsafeHeaderValue(result.value))
    return { issues: [{ message: `Invalid header: ${header.name}` }] };
  return { value: result.value };
}

// validateHeaderValues exige un objeto salvo cuando todas las cabeceras son opcionales.
async function validateHeaderValues(value: unknown, expected: ReadonlyMap<string, ExpectedHeader>) {
  if (value === undefined && ![...expected.values()].some((header) => header.required))
    return { value };
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return { issues: [{ message: 'Expected header object' }] };
  return validateHeaderObject(value, expected);
}

// validateHeaderObject normaliza nombres y rechaza duplicados sin divulgar valores.
async function validateHeaderObject(value: object, expected: ReadonlyMap<string, ExpectedHeader>) {
  const found = new Set<string>();
  const output: [string, unknown][] = [];
  for (const [name, item] of Object.entries(value)) {
    const key = name.toLowerCase();
    const header = expected.get(key);
    if (!header || found.has(key))
      return { issues: [{ message: 'Unexpected or duplicate header' }] };
    found.add(key);
    const result = await validateHeaderItem(header, item);
    if (result.issues) return result;
    if (result.value !== undefined) output.push([header.name, result.value]);
  }
  for (const [key, header] of expected)
    if (header.required && !found.has(key))
      return { issues: [{ message: `Missing header: ${header.name}` }] };
  return { value: Object.fromEntries(output) };
}

// requestHeaders valida nombres y valores sin incluir credenciales en los errores.
export function requestHeaders(
  headers: readonly HeaderSpec[],
  resolve: ResolveValidator,
): StandardSchemaV1 {
  const expected = new Map<string, ExpectedHeader>();
  for (const header of headers) {
    const key = header.name.toLowerCase();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(header.name) || expected.has(key))
      throw new Error('Invalid or duplicate client header name');
    expected.set(key, {
      name: header.name,
      required: header.required,
      schema: resolve(header.schema),
    });
  }
  return {
    '~standard': {
      version: 1,
      vendor: 'tinfra',
      validate: (value) => validateHeaderValues(value, expected),
    },
  };
}

// unsafeHeaderValue impide caracteres que Headers no puede transmitir sin filtrar el valor.
function unsafeHeaderValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(unsafeHeaderValue);
  if (typeof value !== 'string') return false;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0 || code === 10 || code === 13 || code > 255) return true;
  }
  return false;
}
