import { createHash } from 'node:crypto';
import { dirname, relative } from 'node:path';
import type { JsonValue } from '../../../protocols/contracts/json-schema';
import type {
  PortableHttpContract,
  PortableHttpOperation,
} from '../../../protocols/contracts/http';
import type { ArtifactInputs } from '../../artifacts';
import { bundleSchemas } from '../../schemas/json-schema';
import { decodeContract } from './portable';
import { operationFile } from './operation-file';

type Entry = { readonly operation: PortableHttpOperation; readonly hash: string };
const maxBytes = 128 * 1024;

function relativeImport(from: string, to: string): string {
  const path = relative(dirname(from), to).replaceAll('\\', '/').replace(/\.ts$/, '');
  return path.startsWith('.') ? path : `./${path}`;
}
function jsonArray(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function collectChildren(key: string, child: JsonValue, visit: (id: string) => void): void {
  if (['items', 'additionalProperties', 'not'].includes(key)) collect(child, visit);
  else if (['allOf', 'anyOf', 'oneOf'].includes(key) && jsonArray(child))
    child.forEach((item) => collect(item, visit));
  else if (
    ['properties', '$defs', 'patternProperties'].includes(key) &&
    child !== null &&
    typeof child === 'object' &&
    !Array.isArray(child)
  ) {
    Object.values(child).forEach((item) => collect(item, visit));
  }
}

function collect(value: JsonValue, visit: (id: string) => void): void {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (key === '$ref' && typeof child === 'string') visit(child);
    else collectChildren(key, child, visit);
  }
}

function groupContract(
  contract: PortableHttpContract,
  entries: readonly Entry[],
): PortableHttpContract {
  const schemas = new Map(contract.schemas.map((schema) => [schema.id, schema]));
  const selected = new Set<string>();
  function include(id: string): void {
    if (selected.has(id)) return;
    const schema = schemas.get(id);
    if (!schema) throw new Error(`Unknown schema: ${id}`);
    selected.add(id);
    collect(schema.schema, include);
  }
  for (const { operation } of entries) {
    operation.parameters.forEach((item) => include(item.schema));
    if (operation.requestBody) include(operation.requestBody.schema);
    operation.responses.forEach((item) => {
      if (item.schema !== undefined) include(item.schema);
    });
  }
  return {
    ...contract,
    schemas: contract.schemas.filter((schema) => selected.has(schema.id)),
    operations: entries.map((item) => item.operation),
  };
}

function paths(
  entries: readonly Entry[],
  prefix: string,
  offset: number,
): readonly { entry: Entry; path: string }[] {
  if (entries.length <= 16)
    return entries.map((entry) => ({ entry, path: `${prefix}/${entry.operation.id}.ts` }));
  if (offset >= 64) throw new Error('Operation hash collision');
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const digit = entry.hash[offset];
    if (digit === undefined) throw new Error('Operation hash exhausted');
    const group = groups.get(digit) ?? [];
    group.push(entry);
    groups.set(digit, group);
  }
  return [...groups].flatMap(([digit, group]) => paths(group, `${prefix}/${digit}`, offset + 1));
}

const runtime = `import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020.js';
const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
type Standard<T> = { readonly '~standard': { readonly version: 1; readonly vendor: string; readonly types?: { readonly input: T; readonly output: T }; readonly validate: (value: unknown) => { readonly value: T } | { readonly issues: readonly { readonly message: string }[] } } };
function wrap<T>(check: ValidateFunction<T>): Standard<T> {
  return { '~standard': { version: 1, vendor: 'tinfra', validate(value) {
    if (check(value)) return { value };
    return { issues: (check.errors ?? []).map((issue) => ({ message: issue.instancePath + ' ' + (issue.message ?? 'invalid') })) };
  } } };
}
export function createValidators(id: string, definitions: object) {
  ajv.addSchema({ $id: id, $defs: definitions });
  function validator<T>(name: string): Standard<T> {
    const check = ajv.getSchema<T>(id + '#/$defs/' + name);
    if (!check) throw new Error('Missing generated schema: ' + name);
    return wrap(check);
  }
  function parameterValidator<T>(schema: object): Standard<T> {
    return wrap(ajv.compile<T>({ ...schema, $defs: definitions }));
  }
  return { validator, parameterValidator };
}
export const empty: Standard<undefined> = { '~standard': { version: 1, vendor: 'tinfra', validate(value) { return value === undefined ? { value: undefined } : { issues: [{ message: 'Expected an empty response' }] }; } } };
export function optional<T>(schema: Standard<T>): Standard<T | undefined> {
  return { '~standard': { version: 1, vendor: 'tinfra', validate(value) {
    return value === undefined ? { value: undefined } : schema['~standard'].validate(value);
  } } };
}
`;

export async function generateClient(input: PortableHttpContract): Promise<ArtifactInputs> {
  const contract = decodeContract(input);
  const buckets = new Map<string, Entry[]>();
  const names = new Set<string>();
  for (const operation of contract.operations) {
    if (!/^[A-Za-z_$][\w$]*$/.test(operation.id) || names.has(operation.id))
      throw new Error(`Invalid or duplicate operationId: ${operation.id}`);
    names.add(operation.id);
    const hash = createHash('sha256').update(operation.id).digest('hex');
    const group = buckets.get(hash.slice(0, 2)) ?? [];
    group.push({ operation, hash });
    buckets.set(hash.slice(0, 2), group);
  }
  const files: Record<string, string> = { 'runtime.ts': runtime };
  for (const [key, entries] of [...buckets].toSorted(([a], [b]) => a.localeCompare(b))) {
    if (entries.length > 64) throw new Error(`Operation bucket ${key} exceeds 64 operations`);
    const group = groupContract(contract, entries);
    const bundle = bundleSchemas(group.schemas);
    const groupPath = `schemas/${key[0]}/${key[1]}.ts`;
    files[groupPath] =
      `import { createValidators } from ${JSON.stringify(relativeImport(groupPath, 'runtime.ts'))};\nconst definitions = ${JSON.stringify(bundle.schema.$defs, null, 2)};\nexport const { validator, parameterValidator } = createValidators(${JSON.stringify(`urn:tinfra:${key}:${createHash('sha256').update(JSON.stringify(bundle.schema)).digest('hex')}`)}, definitions);\n`;
    for (const item of paths(entries, `operations/${key[0]}/${key[1]}`, 2)) {
      files[item.path] = await operationFile(item.entry.operation, item.path, groupPath, {
        names: bundle.names,
        definitions: bundle.schema.$defs,
      });
    }
  }
  for (const [path, content] of Object.entries(files))
    if (Buffer.byteLength(content) > maxBytes)
      throw new Error(`Generated artifact exceeds 128 KiB: ${path}`);
  return {
    files,
    generator: 'tinfra-compiler-1',
    dependencies: { ajv: '8.17.1', typescriptGenerator: '15.0.4' },
    sources: input.sources,
  };
}
