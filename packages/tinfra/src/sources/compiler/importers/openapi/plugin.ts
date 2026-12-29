import { Effect } from 'effect';
import { DocumentService } from '../../documents';
import { importDocuments, type OpenApiImportOptions } from './import';
import { OpenApiImportError } from './errors';
import { ignoring } from './ignore';

export const openApiImporter = {
  id: 'tinfra.openapi',
  version: '1',
  sourceFormat: 'openapi-3.1',
  requiredCapabilities: ['filesystem.read'],
  load: (options: OpenApiImportOptions & { readonly path: string }) =>
    Effect.gen(function* () {
      const service = yield* DocumentService;
      const documents = yield* service.open(
        options.roots,
        options.ignore && ignoring(options.ignore),
      );
      const contract = yield* Effect.tryPromise({
        try: () => importDocuments(options.path, documents, options.limits),
        catch: (cause) => new OpenApiImportError(cause),
      });
      return { contract, diagnostics: [] };
    }),
};
