import type {
  PortableHttpContract,
  PortableHttpOperation,
} from '../../../../protocols/contracts/http';
import { jsonSchemaCodec } from '../../../../protocols/contracts/json-schema';
import { Schemas } from '../../schemas/json-schema';
import { Documents, type DocumentSession, record } from '../../documents';
import { operation } from './operation';
import { compileDocument } from './compile';
import { only } from './components';
import type { ImportContext } from './components';
import { ignoring } from './ignore';
import type { OpenApiIgnorable } from './ignore';

export interface OpenApiImportOptions {
  readonly roots: readonly string[];
  /**
   * Parts of the document to drop instead of rejecting (see {@link OpenApiIgnorable}). Anything not
   * listed still fails with `unsupported field`.
   */
  readonly ignore?: readonly OpenApiIgnorable[];
  /** Raises the size of the slice the importer accepts; defaults are 20 operations and 128 schemas. */
  readonly limits?: { readonly operations?: number; readonly schemas?: number };
}

const defaultLimits = { operations: 20, schemas: 128 };
function validatePath(path: string): void {
  if (
    !path.startsWith('/') ||
    /[:?#]/.test(path) ||
    /[{}]/.test(path.replaceAll(/\{[A-Za-z0-9_]+\}/g, ''))
  )
    throw new Error(`Unsupported path: ${path}`);
}

export function importOpenApi(
  path: string,
  options: OpenApiImportOptions,
): Promise<PortableHttpContract> {
  if (path.endsWith('.tsp'))
    return Promise.reject(
      new Error(
        `importOpenApi takes an OpenAPI document: for ${path} use a TypeSpec source, { kind: 'typespec', entry }, which compiles it`,
      ),
    );
  return importCancellableOpenApi(path, options);
}

export async function importCancellableOpenApi(
  path: string,
  options: OpenApiImportOptions,
  signal?: AbortSignal,
): Promise<PortableHttpContract> {
  const documents = await Documents.create(
    options.roots,
    options.ignore && ignoring(options.ignore),
  );
  // Loaded under its own path, so relative references resolve as they would next to the file.
  if (path.endsWith('.tsp')) await documents.load(path, await compileDocument(path, signal));
  return importDocuments(path, documents, options.limits);
}

export async function importDocuments(
  path: string,
  documents: DocumentSession,
  limits?: OpenApiImportOptions['limits'],
): Promise<PortableHttpContract> {
  const document = await documents.load(path);
  const root = record(document.value, document.id);
  only(root, ['openapi', 'info', 'paths', 'components', 'tags', 'externalDocs'], document.id);
  if (typeof root.openapi !== 'string' || !/^3\.1\.\d+$/.test(root.openapi))
    throw new Error('Only OpenAPI 3.1 is supported');
  validateComponents(root.components, document.id);
  const paths = record(root.paths, `${document.id}#/paths`);
  const schemas = new Schemas(documents);
  const operations: PortableHttpOperation[] = [];
  await importPaths(paths, { documents, schemas, document }, operations);
  if (new Set(operations.map((item) => item.id)).size !== operations.length)
    throw new Error('Duplicate operationId');
  const contract: PortableHttpContract = {
    version: 1,
    protocol: 'http',
    sources: documents.sources(),
    schemas: schemas.all(),
    operations,
  };
  checkSize(
    { operations: operations.length, schemas: contract.schemas.length },
    { ...defaultLimits, ...limits },
  );
  jsonSchemaCodec.bundleSchemas(contract.schemas);
  return contract;
}

function checkSize(found: typeof defaultLimits, maximum: typeof defaultLimits): void {
  const raise = (['operations', 'schemas'] as const)
    .filter((part) => found[part] > maximum[part])
    .map((part) => `${part}: ${found[part]}`);
  if (raise.length === 0) return;
  throw new Error(
    `Compiler slice limit exceeded: ${found.operations} operations and ${found.schemas} schemas, maximum ${maximum.operations} operations and ${maximum.schemas} schemas. Raise it with \`limits: { ${raise.join(', ')} }\``,
  );
}

function validateComponents(value: unknown, documentId: string): void {
  if (value === undefined) return;
  const components = record(value, `${documentId}#/components`);
  only(
    components,
    ['schemas', 'parameters', 'responses', 'requestBodies'],
    `${documentId}#/components`,
  );
}

async function importPaths(
  paths: Record<string, unknown>,
  context: ImportContext,
  operations: PortableHttpOperation[],
): Promise<void> {
  for (const [pathName, value] of Object.entries(paths).toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    validatePath(pathName);
    const pathItem = record(value, pathName);
    only(pathItem, ['get', 'post', 'put', 'patch', 'delete', 'summary', 'description'], pathName);
    const operationCount = operations.length;
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const methodValue = pathItem[method.toLowerCase()];
      if (methodValue !== undefined)
        operations.push(await operation(context, pathName, method, methodValue));
    }
    if (operations.length === operationCount)
      throw new Error(`${pathName}: path item must contain a supported operation`);
  }
}
