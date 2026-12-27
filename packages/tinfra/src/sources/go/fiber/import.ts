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
import { defineSourceAdapter, httpMethods } from '../../core';
import type { ContractImporter, ImportResult } from '../../core';
import { FiberSourceError } from './errors';
import type { FiberSourceOptions } from './model';

async function importFiberSource(
  input: FiberSourceOptions,
  signal: AbortSignal,
): Promise<PortableHttpContract> {
  validateOptions(input);
  const output = await runAnalyzer(
    'fiber',
    input,
    signal,
    (message, cause) => new FiberSourceError('FIBER_ANALYZER_FAILED', message, { cause }),
  );
  const report = decodeReport(JSON.parse(output));
  validateReport(report, input);
  return portableContract(
    report,
    'fiber',
    (error) => new FiberSourceError('FIBER_IMPORT_FAILED', error.message, { cause: error }),
  );
}

/** `caller` is handed on rather than interrupting, so it rejects only once everything has stopped. */
const loadFiberSource = (options: FiberSourceOptions, caller?: AbortSignal) =>
  Effect.runPromise(
    Effect.tryPromise({
      try: async (signal) => ({
        contract: await importFiberSource(options, caller ?? signal),
        diagnostics: [],
      }),
      catch: (cause) =>
        cause instanceof FiberSourceError
          ? cause
          : new FiberSourceError(
              'FIBER_IMPORT_FAILED',
              cause instanceof Error
                ? `Could not load Fiber source: ${cause.message}`
                : 'Could not load Fiber source',
              { cause },
            ),
    }),
  );

export const fiberSourceImporter = {
  id: 'tinfra.fiber-source',
  version: '1',
  sourceFormat: 'fiber-source',
  requiredCapabilities: ['filesystem.read'],
  load: (options) => loadFiberSource(options),
} satisfies ContractImporter<FiberSourceOptions, Promise<ImportResult<PortableHttpContract>>>;

const fiberSourceSchema = Schema.Struct({
  kind: Schema.Literal('fiber'),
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
const decodeFiberSource = Schema.decodeUnknownSync(fiberSourceSchema, {
  onExcessProperty: 'error',
});

export const fiberSourceAdapter = defineSourceAdapter<FiberSourceOptions, PortableHttpContract>({
  kind: 'fiber',
  version: '1',
  decode: decodeFiberSource,
  discover: (input, context) => {
    // Resolved before loading so a missing analyzer is reported as such.
    const analyzer = input.analyzer
      ? resolveGoAnalyzer(resolve(context.cwd, input.analyzer))
      : undefined;
    return loadFiberSource(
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
