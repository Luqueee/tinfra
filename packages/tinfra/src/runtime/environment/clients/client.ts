import type { HttpCredentials } from '../../../protocols/clients/http';
import type { DatabaseSchema } from '../../databases';
import type { Resource } from '../../resources';
import { isGenerated } from './manifest';
import type { Generated } from './manifest';
import { databaseClient } from './database';
import { documentsClient } from './documents';
import type { DocumentOptions } from './documents';
import { storeClient } from './store';

/** What a binding can add next to the outputs of its resource. */
export interface ClientOptions {
  /** A generated project contract. Bind a manual one with `client: http.bind(contract)`. */
  readonly contract?: Generated<unknown>;
  /** Authenticates every request of the `contract` client; needs a `contract`. */
  readonly credentials?: HttpCredentials;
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
    readonly signal: AbortSignal;
    readonly outputRoot: string;
    readonly outputProject?: string;
  },
) => Promise<unknown>;

export type ClientFactory<Client> = (
  outputs: Readonly<Record<string, string>>,
  context: {
    readonly signal: AbortSignal;
    readonly outputRoot: string;
    readonly outputProject?: string;
  },
) => Promise<Client>;

function generatedClient(
  contract: Generated<unknown>,
  credentials?: HttpCredentials,
): ResourceClientFactory {
  return async (outputs) => {
    if (outputs['url'] === undefined) throw new TypeError('A resource with a contract needs a url');
    // Keep the HTTP adapter out of a cold import.
    const { bindService } = await import('./manifest');
    return bindService(outputs['url'], contract.service, credentials);
  };
}

/** The client a resource gives itself: its key-value store or its documents. */
function resourceClient(options: ClientOptions): ResourceClientFactory | undefined {
  if (options.store) return storeClient;
  return options.documents ? documentsClient(options.documents) : undefined;
}

/** The client factory of a binding's options, if it asked for one. */
export function clientOf(options: ClientOptions | undefined): ResourceClientFactory | undefined {
  if (!options) return undefined;
  if (options.client) {
    if ([options.contract, options.schema, options.store, options.documents].some(Boolean))
      throw new TypeError(
        'A client factory cannot be combined with contract, schema, store or documents',
      );
    const factory = options.client;
    return (outputs, _resource, context) => factory(outputs, context);
  }
  if (options.credentials && !options.contract)
    throw new TypeError('credentials need a contract: they authenticate its client');
  if (options.contract) {
    if (!isGenerated(options.contract))
      throw new TypeError(
        '`contract` takes a generated contract; bind another with `client: http.bind(contract)`',
      );
    return generatedClient(options.contract, options.credentials);
  }
  if (options.schema) return databaseClient(options.schema);
  return resourceClient(options);
}
