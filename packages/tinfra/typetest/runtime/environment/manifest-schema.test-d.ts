import type { ManifestService } from '../../../src/runtime/environment/clients/manifest';
import type { service } from '../../../src/runtime/environment/clients/manifest/schema';

// Assignable both ways, with every optional property required so a missing one is caught too.
type Full<T> = T extends object ? { [K in keyof T]-?: Full<T[K]> } : T;
declare const published: Full<Omit<ManifestService, 'definitions'>>;
declare const validated: Full<Omit<typeof service.Type, 'definitions'>>;

export const fromSchema: Full<Omit<ManifestService, 'definitions'>> = validated;
export const toSchema: Full<Omit<typeof service.Type, 'definitions'>> = published;

// Recursive JSON values, compared as they are.
declare const publishedJson: ManifestService['definitions'];
declare const validatedJson: (typeof service.Type)['definitions'];
export const jsonFromSchema: ManifestService['definitions'] = validatedJson;
export const jsonToSchema: (typeof service.Type)['definitions'] = publishedJson;
