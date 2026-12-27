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
  sha256,
  sourcePackageIdentity,
  treeDigest,
} from '../../sources';
import type { OpenApiImportOptions, OpenApiSourceOptions, SourceAdapter } from '../../sources';
import type { SourceContext } from '../../sources/core';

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
  async plan(source: unknown, context: SourceContext) {
    const { path: sourcePath, methods } = descriptorSource(source);
    const path = resolve(context.cwd, sourcePath);
    context.signal.throwIfAborted();
    const contract = await importDescriptorSet(path, {
      roots: [context.cwd],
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
    const bytes = await descriptorBytes(path, context.signal);
    return generateClients({ ...contract, services }, bytes);
  },
};

const sourceSchema = Schema.Struct({
  kind: Schema.Literal('openapi'),
  files: Schema.Array(Schema.String),
  roots: Schema.optionalKey(Schema.Array(Schema.String)),
  ignore: Schema.optionalKey(Schema.Array(Schema.Literals(['extensions', 'security', 'headers']))),
  limits: Schema.optionalKey(
    Schema.Struct({
      operations: Schema.optionalKey(Schema.Number),
      schemas: Schema.optionalKey(Schema.Number),
    }),
  ),
});
const decodeSource = Schema.decodeUnknownSync(sourceSchema, { onExcessProperty: 'error' });

function decode(source: unknown): OpenApiSourceOptions {
  const { kind: _kind, ...options } = decodeSource(source);
  if (options.files.length === 0) throw new Error('An OpenAPI source needs at least one file');
  return options;
}

function importOptions(options: OpenApiSourceOptions, cwd: string): OpenApiImportOptions {
  return {
    roots: (options.roots ?? ['.']).map((root) => resolve(cwd, root)),
    ...(options.ignore === undefined ? {} : { ignore: options.ignore }),
    ...(options.limits === undefined ? {} : { limits: options.limits }),
  };
}

async function discover(options: OpenApiSourceOptions, { cwd, signal }: SourceContext) {
  const settings = importOptions(options, cwd);
  const contracts: PortableHttpContract[] = [];
  for (const file of options.files) {
    try {
      contracts.push(await importCancellableOpenApi(resolve(cwd, file), settings, signal));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`${file}: ${message}`, { cause });
    }
  }
  return { contract: mergeContracts(contracts), diagnostics: [] };
}

async function fingerprint(options: OpenApiSourceOptions, cwd: string) {
  // shortcut: TypeSpec sources are compiled on every run, because only compiling tells which files
  // and libraries were read; digest those with the cache entry if compile time hurts.
  if (options.files.some((file) => file.endsWith('.tsp'))) return undefined;
  try {
    const settings = importOptions(options, cwd);
    const roots = await Promise.all(
      settings.roots.map((root) => treeDigest(root, { sourceFilter: /\.(?:ya?ml|json)$/ })),
    );
    return sha256(
      JSON.stringify({
        files: options.files.map((file) => resolve(cwd, file)),
        settings,
        roots,
        adapterCode: (await sourcePackageIdentity()).code,
      }),
    );
  } catch {
    return undefined;
  }
}

export const openApiSourceAdapter: SourceAdapter<PortableHttpContract> = defineSourceAdapter<
  OpenApiSourceOptions,
  PortableHttpContract
>({
  kind: 'openapi',
  version: '1',
  decode,
  discover: (options, context) => discover(options, context),
  fingerprint: (options, context) => fingerprint(options, context.cwd),
});
