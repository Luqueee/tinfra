import type { DatabaseSchema } from '../../databases';
import type { Resource } from '../../resources';
import { databaseClient } from './database';
import { documentsClient } from './documents';
import type { DocumentOptions } from './documents';
import { storeClient } from './store';

/** What a binding can add next to the outputs of its resource. */
export interface ClientOptions {
  readonly schema?: DatabaseSchema;
  readonly store?: true;
  readonly documents?: DocumentOptions;
  readonly client?: ClientFactory<unknown>;
  /** More clients, each under its alias in the test's `clients`; the primary stays `client`. */
  readonly clients?: Readonly<Record<string, ClientFactory<unknown>>>;
  /** Makes `client` and `clients` per test instead of once for whoever shares the resource. */
  readonly clientScope?: 'test';
}

/** Builds the `client` the test receives for a resource, from its outputs and the resource itself. */
export type ResourceClientFactory = (
  outputs: Readonly<Record<string, string>>,
  resource: Resource,
  context: {
    /** The name of the binding, with the prefix of `include`. */
    readonly binding: string;
    readonly signal: AbortSignal;
    readonly outputRoot: string;
    readonly outputProject?: string;
  },
) => Promise<unknown>;

export type ClientFactory<Client> = (
  outputs: Readonly<Record<string, string>>,
  context: {
    /** The name of the binding, with the prefix of `include`. */
    readonly binding: string;
    readonly signal: AbortSignal;
    readonly outputRoot: string;
    readonly outputProject?: string;
  },
) => Promise<Client>;

/** The client a resource gives itself: its key-value store or its documents. */
function resourceClient(options: ClientOptions): ResourceClientFactory | undefined {
  if (options.store) return storeClient;
  return options.documents ? documentsClient(options.documents) : undefined;
}

/** The client factory of a binding's options, if it asked for one. */
export function clientOf(options: ClientOptions | undefined): ResourceClientFactory | undefined {
  if (!options) return undefined;
  if (options.client) {
    if ([options.schema, options.store, options.documents].some(Boolean))
      throw new TypeError('A client factory cannot be combined with schema, store or documents');
    const factory = options.client;
    return (outputs, _resource, context) => factory(outputs, context);
  }
  if (options.schema) return databaseClient(options.schema);
  return resourceClient(options);
}
