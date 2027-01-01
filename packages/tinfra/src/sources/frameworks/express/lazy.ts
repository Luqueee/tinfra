import { resolve } from 'node:path';
import { Schema } from 'effect';
import type { PortableHttpContract } from '../../../protocols/contracts/http';
import { defineSourceAdapter, httpMethods } from '../../core';
import type { ContractImporter, ImportResult, SourceAdapter } from '../../core';
import type { ExpressSourceOptions } from './model';
import { expressFingerprint } from './cache/fingerprint';
// Load the optional TypeScript parser only when this adapter is used.
export const expressSourceImporter: ContractImporter<
  ExpressSourceOptions,
  Promise<ImportResult<PortableHttpContract>>
> = {
  id: 'tinfra.express-source',
  version: '1',
  sourceFormat: 'express-source',
  requiredCapabilities: ['filesystem.read'],
  load: async (options) => (await import('./import')).expressSourceImporter.load(options),
};
const sourceSchema = Schema.Struct({
  kind: Schema.Literal('express'),
  root: Schema.String,
  entry: Schema.String,
  operation: Schema.Struct({
    id: Schema.String,
    path: Schema.String,
    method: Schema.optionalKey(Schema.Literals(httpMethods)),
  }),
});
const decode = Schema.decodeUnknownSync(sourceSchema, { onExcessProperty: 'error' });
export const expressSourceAdapter: SourceAdapter<PortableHttpContract> = defineSourceAdapter<
  ExpressSourceOptions,
  PortableHttpContract
>({
  kind: 'express',
  version: '1',
  decode,
  discover: async (input, context) => {
    context.signal.throwIfAborted();
    return expressSourceImporter.load({
      root: resolve(context.cwd, input.root),
      entry: input.entry,
      operation: input.operation,
    });
  },
  fingerprint: (input, context) => expressFingerprint(input, context.cwd),
});
