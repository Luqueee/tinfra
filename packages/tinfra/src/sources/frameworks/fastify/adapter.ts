import { resolve } from 'node:path';
import { Schema } from 'effect';
import type { PortableHttpContract } from '../../../protocols/contracts/http';
import { defineSourceAdapter, httpMethods } from '../../core';
import type { ContractImporter, ImportResult, SourceAdapter } from '../../core';
import type { FastifySourceOptions } from './model';
import { fastifyFingerprint } from './cache/fingerprint';

// Load the optional TypeScript parser only when this adapter is used.
export const fastifySourceImporter: ContractImporter<
  FastifySourceOptions,
  Promise<ImportResult<PortableHttpContract>>
> = {
  id: 'tinfra.fastify-source',
  version: '1',
  sourceFormat: 'fastify-source',
  requiredCapabilities: ['filesystem.read'],
  load: async (options) => (await import('./import')).fastifySourceImporter.load(options),
};
const sourceSchema = Schema.Struct({
  kind: Schema.Literal('fastify'),
  root: Schema.String,
  entry: Schema.String,
  operations: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      path: Schema.String,
      method: Schema.optionalKey(Schema.Literals(httpMethods)),
    }),
  ),
});
const decode = Schema.decodeUnknownSync(sourceSchema, { onExcessProperty: 'error' });
export const fastifySourceAdapter: SourceAdapter<PortableHttpContract> = defineSourceAdapter<
  FastifySourceOptions,
  PortableHttpContract
>({
  kind: 'fastify',
  version: '1',
  decode,
  discover: async (input, context) => {
    context.signal.throwIfAborted();
    return fastifySourceImporter.load({
      root: resolve(context.cwd, input.root),
      entry: input.entry,
      operations: input.operations,
    });
  },
  fingerprint: (input, context) => fastifyFingerprint(input, context.cwd),
});
