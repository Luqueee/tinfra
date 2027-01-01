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

export interface ClientFactory<Client, View = Client> {
  (
    outputs: Readonly<Record<string, string>>,
    context: {
      /** The name of the binding, with the prefix of `include`. */
      readonly binding: string;
      readonly signal: AbortSignal;
      readonly outputRoot: string;
      readonly outputProject?: string;
    },
  ): Promise<Client>;
  /**
   * Gives each consumer its own view of the client, which is made once: every test that uses the
   * binding receives what this returns, as do a direct session and a script, once for their life.
   * `signal` aborts when that consumer ends, fails, times out or is cancelled; calls pending
   * through the view should then end as cancelled. A view that is `AsyncDisposable`, and is not
   * the client itself, is disposed before the client. Factories of longer-lived values receive
   * the client.
   */
  // A method, so that a factory of any client is still a `ClientFactory<unknown>`.
  scoped?(client: Client, context: { readonly signal: AbortSignal }): View | Promise<View>;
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
    if ([options.schema, options.store, options.documents].some(Boolean))
      throw new TypeError('A client factory cannot be combined with schema, store or documents');
    const factory = options.client;
    return (outputs, _resource, context) => factory(outputs, context);
  }
  if (options.schema) return databaseClient(options.schema);
  return resourceClient(options);
}
