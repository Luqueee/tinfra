import {
  decodeReport,
  goFingerprint,
  portableContract,
  resolveGoAnalyzer,
  runAnalyzer,
  validateOptions,
  validateReport,
} from '../helper';
import { resolve } from 'node:path';
import type { PortableHttpContract } from '../../../protocols/contracts/http';
import { Effect, Schema } from 'effect';
import { defineSourceAdapter, httpMethods, SourceError } from '../../core';
import type { ContractImporter, ImportResult } from '../../core';
import type { GinSourceOptions } from './model';

async function importGinSource(
  input: GinSourceOptions,
  signal: AbortSignal,
): Promise<PortableHttpContract> {
  validateOptions(input);
  const output = await runAnalyzer(
    'gin',
    input,
    signal,
    (message, cause) => new SourceError('gin', 'gin_analyzer_failed', message, { cause }),
  );
  const report = decodeReport(JSON.parse(output));
  validateReport(report, input);
  return portableContract(
    report,
    'gin',
    (error) => new SourceError('gin', 'gin_import_failed', error.message, { cause: error }),
  );
}

/** `caller` is handed on rather than interrupting, so it rejects only once everything has stopped. */
const loadGinSource = (options: GinSourceOptions, caller?: AbortSignal) =>
  Effect.runPromise(
    Effect.tryPromise({
      try: async (signal) => ({
        contract: await importGinSource(options, caller ?? signal),
        diagnostics: [],
      }),
      catch: (cause) =>
        cause instanceof SourceError
          ? cause
          : new SourceError(
              'gin',
              'gin_import_failed',
              cause instanceof Error
                ? `Could not load Gin source: ${cause.message}`
                : 'Could not load Gin source',
              { cause },
            ),
    }),
  );

export const ginSourceImporter = {
  id: 'tinfra.gin-source',
  version: '1',
  sourceFormat: 'gin-source',
  requiredCapabilities: ['filesystem.read'],
  load: (options) => loadGinSource(options),
} satisfies ContractImporter<GinSourceOptions, Promise<ImportResult<PortableHttpContract>>>;

const ginSourceSchema = Schema.Struct({
  kind: Schema.Literal('gin'),
  root: Schema.String,
  analyzer: Schema.optionalKey(Schema.String),
  operations: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      path: Schema.String,
      method: Schema.optionalKey(Schema.Literals(httpMethods)),
    }),
  ),
});
const decodeGinSource = Schema.decodeUnknownSync(ginSourceSchema, {
  onExcessProperty: 'error',
});

export const ginSourceAdapter = defineSourceAdapter<GinSourceOptions, PortableHttpContract>({
  kind: 'gin',
  version: '1',
  decode: decodeGinSource,
  discover: (input, context) => {
    // Resolved before loading so a missing analyzer is reported as such.
    const analyzer = input.analyzer
      ? resolveGoAnalyzer(resolve(context.cwd, input.analyzer))
      : undefined;
    return loadGinSource(
      {
        root: resolve(context.cwd, input.root),
        ...(analyzer === undefined ? {} : { analyzer }),
        operations: input.operations,
      },
      context.signal,
    );
  },
  fingerprint: (input, context) => goFingerprint(input, context.cwd),
});
