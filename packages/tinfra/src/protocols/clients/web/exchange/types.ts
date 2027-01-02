import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Assertable, HttpRequestOptions } from '../../http';

export type ObservedSource<S extends number> =
  | { readonly source: 'network'; readonly networkStatus: S }
  | { readonly source: 'cache' | 'service-worker'; readonly networkStatus: undefined }
  | (200 extends S ? { readonly source: 'revalidated'; readonly networkStatus: 304 } : never);

/** What `capture: 'metadata'` reports: no body is read and no data is exposed. */
export type BrowserMetadata = { readonly status: number } & (
  | ObservedSource<number>
  | { readonly source: 'unknown'; readonly networkStatus: undefined }
);

/** An executable HTTP operation, such as `orders.createOrder`. */
export interface WebOperation {
  readonly method: string;
  readonly path: string;
  readonly responses: Readonly<Record<number, StandardSchemaV1 | undefined>>;
}

type ObservationRequest<B> = [B] extends [StandardSchemaV1]
  ? { readonly body: StandardSchemaV1.InferOutput<B> }
  : {};
type StatusCode<K> = K extends number ? K : K extends `${infer S extends number}` ? S : never;
type WebBranch<K, V, B> = {
  readonly status: StatusCode<K>;
  readonly ok: `${StatusCode<K>}` extends `2${string}` ? true : false;
  readonly data: V extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<V> : undefined;
  readonly request: ObservationRequest<B>;
} & ObservedSource<StatusCode<K>>;

/** One validated exchange the browser made, narrowed by `expectStatus`. */
export type WebResult<O extends WebOperation, B = undefined> = Assertable<WebBranches<O, B>>;

// Distributed, so that a union of operations gives the union of their results.
type WebBranches<O extends WebOperation, B> = O extends WebOperation
  ? { [K in keyof O['responses']]: WebBranch<K, O['responses'][K], B> }[keyof O['responses']]
  : never;

// Statuses typed as any number tell neither `ok` nor what `expectStatus` narrows to.
type Widened<O extends WebOperation> = O extends WebOperation
  ? number extends keyof O['responses']
    ? O
    : never
  : never;
type Declared<O extends WebOperation> = [Widened<O>] extends [never] ? unknown : never;

/** What makes the browser send the requests; it is called once. */
export type BrowserAction = () => void | Promise<void>;

export type ObserveOptions = HttpRequestOptions & {
  /** What tells the request to observe apart. */
  readonly match?: {
    /** An http(s) origin such as `http://localhost:8000`; by default, the page's own. */
    readonly origin?: string;
    /** Header values the request must have. */
    readonly headers?: Readonly<Record<string, string>>;
  };
};

export interface BrowserObserver {
  /**
   * Observes, without sending anything, the exchange one action makes the page perform.
   *
   * @throws Without running the action, when the driver cannot observe what was asked, another
   * observation could claim the same request, or the worker has no room for its bodies.
   * @throws When the action fails, a deadline or `signal` wins, a second request qualifies, or
   * the exchange cannot be proved; nothing is sent again.
   */
  readonly observe: {
    <const G extends Readonly<Record<string, WebOperation>>>(
      operations: keyof G extends never ? never : G & Declared<G[keyof G]>,
      action: BrowserAction,
      options?: HttpRequestOptions,
    ): Promise<{ readonly [K in keyof G]: WebResult<G[K]> }>;
    <O extends WebOperation, B extends StandardSchemaV1>(
      operation: O & Declared<O>,
      action: BrowserAction,
      options: ObserveOptions & {
        readonly request: { readonly body: B };
        readonly capture?: never;
      },
    ): Promise<WebResult<O, B>>;
    <O extends WebOperation>(
      operation: O & Declared<O>,
      action: BrowserAction,
      options?: ObserveOptions & { readonly request?: never; readonly capture?: never },
    ): Promise<WebResult<O>>;
    // Last, so that `ReturnType` of the method is a concrete type.
    (
      operation: WebOperation,
      action: BrowserAction,
      options: ObserveOptions & { readonly capture: 'metadata' },
    ): Promise<BrowserMetadata>;
  };
}
