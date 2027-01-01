import type { Resource } from '../../resources';

/** What a binding can add next to the outputs of its resource. */
export interface ClientOptions {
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
