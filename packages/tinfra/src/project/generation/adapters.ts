import { createReadStream } from 'node:fs';
import { resolve } from 'node:path';
import { Schema } from 'effect';
import { generateClients } from '../../artifacts';
import { mergeContracts } from '../../protocols/contracts/http';
import type { PortableHttpContract } from '../../protocols/contracts/http';
import {
  defineSourceAdapter,
  importCancellableOpenApi,
  importDescriptorSet,
  SourceError,
} from '../../sources';
import {
  expressSourceAdapter,
  fastifySourceAdapter,
  fiberSourceAdapter,
  ginSourceAdapter,
} from '../../sources';
import type {
  OpenApiImportOptions,
  OpenApiSourceOptions,
  SourceAdapter,
  TypeSpecSourceOptions,
} from '../../sources';
import type { SourceContext } from '../../sources/core';
import { realpath } from 'node:fs/promises';
import type { Bindings, Tinfra } from '../../runtime/environment';
import { projects, resolveOutputRoot } from '../config';
import type { AdapterRegistry, LoadOptions } from '../config';
import type { CommandOptions } from '../config/options';
import { webAdapter } from '../observation';

async function descriptorBytes(path: string, signal: AbortSignal): Promise<Buffer> {
  const maximum = 1_048_576;
  const chunks: Buffer[] = [];
  let size = 0;
  const stream: AsyncIterable<unknown> = createReadStream(path, { end: maximum, signal });
  for await (const chunk of stream) {
    if (!Buffer.isBuffer(chunk)) throw new Error('Invalid descriptor stream');
    size += chunk.length;
    if (size > maximum) throw new Error('Oversized descriptor');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function descriptorSource(source: unknown): { path: string; methods?: readonly string[] } {
  if (
    typeof source !== 'object' ||
    source === null ||
    !('path' in source) ||
    typeof source.path !== 'string'
  )
    throw new Error('Descriptor source requires a path');
  const methods = 'methods' in source ? source.methods : undefined;
  if (
    methods !== undefined &&
    (!Array.isArray(methods) || !methods.every((item) => typeof item === 'string'))
  )
    throw new Error('Descriptor methods must be an array of method names');
  return { path: source.path, ...(methods === undefined ? {} : { methods }) };
}

export const descriptorAdapter = {
  kind: 'descriptor',
  module: 'index.js',
  async plan(source: unknown, input: SourceContext) {
    const { path: sourcePath, methods } = descriptorSource(source);
    const path = resolve(input.cwd, sourcePath);
    input.signal.throwIfAborted();
    const contract = await importDescriptorSet(path, {
      roots: [input.cwd],
      ...(methods === undefined ? {} : { methods }),
    });
    const selected = methods === undefined ? undefined : new Set(methods);
    const services =
      selected === undefined
        ? contract.services
        : contract.services.map((service) => ({
            ...service,
            methods: service.methods.filter((method) => selected.has(method.fullName)),
          }));
    const bytes = await descriptorBytes(path, input.signal);
    return generateClients({ ...contract, services }, bytes);
  },
};

const importFields = {
  roots: Schema.optionalKey(Schema.Array(Schema.String)),
  ignore: Schema.optionalKey(Schema.Array(Schema.Literals(['extensions', 'security', 'headers']))),
  limits: Schema.optionalKey(
    Schema.Struct({
      operations: Schema.optionalKey(Schema.Number),
      schemas: Schema.optionalKey(Schema.Number),
    }),
  ),
};
const sourceSchema = Schema.Struct({
  kind: Schema.Literal('openapi'),
  files: Schema.Array(Schema.String),
  ...importFields,
});
const decodeSource = Schema.decodeUnknownSync(sourceSchema, { onExcessProperty: 'error' });

function decode(source: unknown): OpenApiSourceOptions {
  const { kind: _kind, ...options } = decodeSource(source);
  if (options.files.length === 0) throw new Error('An OpenAPI source needs at least one file');
  const typespec = options.files.find((file) => file.endsWith('.tsp'));
  if (typespec !== undefined)
    throw new Error(
      `An OpenAPI source takes OpenAPI documents: for ${typespec} use { kind: 'typespec', entry: '${typespec}' }`,
    );
  return options;
}

function importOptions(
  options: Omit<OpenApiSourceOptions, 'files'>,
  cwd: string,
): OpenApiImportOptions {
  return {
    roots: (options.roots ?? ['.']).map((root) => resolve(cwd, root)),
    ...(options.ignore === undefined ? {} : { ignore: options.ignore }),
    ...(options.limits === undefined ? {} : { limits: options.limits }),
  };
}

async function importFile(
  kind: 'openapi' | 'typespec',
  file: string,
  settings: OpenApiImportOptions,
  { cwd, signal }: SourceContext,
): Promise<PortableHttpContract> {
  signal.throwIfAborted();
  try {
    return await importCancellableOpenApi(resolve(cwd, file), settings, signal);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    signal.throwIfAborted();
    throw new SourceError(kind, `${kind}_import_failed`, `${file}: ${message}`, { cause });
  }
}

async function discover(options: OpenApiSourceOptions, input: SourceContext) {
  const settings = importOptions(options, input.cwd);
  const contracts: PortableHttpContract[] = [];
  for (const file of options.files)
    contracts.push(await importFile('openapi', file, settings, input));
  return { contract: mergeContracts(contracts), diagnostics: [] };
}

// Only reading the references, or compiling, tells which files a document source depends on, so
// these sources are imported on every run instead of being cached.
const uncached = () => Promise.resolve(undefined);

export const openApiSourceAdapter: SourceAdapter<PortableHttpContract> = defineSourceAdapter<
  OpenApiSourceOptions,
  PortableHttpContract
>({ kind: 'openapi', version: '1', decode, discover, fingerprint: uncached });

const typespecSchema = Schema.Struct({
  kind: Schema.Literal('typespec'),
  entry: Schema.String,
  ...importFields,
});
const decodeTypespec = Schema.decodeUnknownSync(typespecSchema, { onExcessProperty: 'error' });

export const typespecSourceAdapter: SourceAdapter<PortableHttpContract> = defineSourceAdapter<
  TypeSpecSourceOptions,
  PortableHttpContract
>({
  kind: 'typespec',
  version: '1',
  decode(source) {
    const { kind: _kind, ...options } = decodeTypespec(source);
    if (!options.entry.endsWith('.tsp'))
      throw new Error(`A TypeSpec source needs a .tsp entry: ${options.entry}`);
    return options;
  },
  async discover(options, input) {
    const settings = importOptions(options, input.cwd);
    return {
      contract: await importFile('typespec', options.entry, settings, input),
      diagnostics: [],
    };
  },
  fingerprint: uncached,
});

export interface ProjectContext {
  readonly cwd: string;
  readonly registry: AdapterRegistry;
  readonly tinfra: Tinfra<Bindings>;
  readonly output: string | undefined;
  /** The output folder of the configuration, whatever `output` overrides it with. */
  readonly configured: string;
  readonly signal: AbortSignal;
}
export async function context(
  options: CommandOptions,
  load: LoadOptions = {},
): Promise<ProjectContext> {
  options.signal?.throwIfAborted();
  const cwd = await realpath(options.cwd ?? process.cwd());
  const {
    registry,
    tinfra,
    output: configuredOutput,
  } = await projects(
    cwd,
    options.project,
    [
      expressSourceAdapter,
      fastifySourceAdapter,
      fiberSourceAdapter,
      ginSourceAdapter,
      openApiSourceAdapter,
      typespecSourceAdapter,
      descriptorAdapter,
      webAdapter,
    ],
    load,
  );
  const configured = options.output ?? configuredOutput;
  const output = configured === undefined ? undefined : await resolveOutputRoot(cwd, configured);
  return {
    cwd,
    registry,
    tinfra,
    output,
    configured: resolve(cwd, configuredOutput ?? '.tinfra'),
    signal: options.signal ?? new AbortController().signal,
  };
}
