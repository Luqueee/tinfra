import type { ExecutableContract, ExecutableOperation } from '../../../contracts/http';
import type {
  HttpClientOptions,
  HttpOperationResult,
  HttpRawResult,
  OperationInput,
  OperationOutput,
} from './types';

export type ConnectionOptions = Omit<HttpClientOptions, 'contract'>;

export type RequestOptions = { readonly signal?: AbortSignal; readonly timeoutMs?: number };
export type CheckedOptions = RequestOptions & { readonly validateRequest?: never };
export type SkipValidation = RequestOptions & { readonly validateRequest: false };

export type CheckedArgs<I> = [I] extends [undefined]
  ? [options?: CheckedOptions]
  : undefined extends I
    ? [input?: I, options?: CheckedOptions]
    : [input: I, options?: CheckedOptions];

type InvalidInput<I> = Readonly<Partial<Record<keyof NonNullable<I>, unknown>>>;

export type ExchangeArgs<I> =
  | CheckedArgs<I>
  | ([I] extends [undefined]
      ? never
      : [input: InvalidInput<I> | Extract<I, undefined>, options: SkipValidation]);

export type Assertable<R extends { readonly status: number }> = R & {
  /** Returns this result narrowed to `status`, or throws naming both statuses. */
  readonly expectStatus: <S extends R['status']>(status: S) => Extract<R, { readonly status: S }>;
};

/** Not callable: an operation named `then` stays a plain property. */
export interface OperationHandle<TOperation extends ExecutableOperation> {
  /** Validated 2xx data; throws on anything else. */
  readonly call: (
    ...args: CheckedArgs<OperationInput<TOperation>>
  ) => Promise<OperationOutput<TOperation>>;
  /** Any declared status, validated. */
  readonly result: (
    ...args: CheckedArgs<OperationInput<TOperation>>
  ) => Promise<Assertable<HttpOperationResult<TOperation>>>;
  /** What was sent and received, without throwing on an unexpected response. */
  readonly exchange: (...args: ExchangeArgs<OperationInput<TOperation>>) => Promise<HttpRawResult>;
}

export type OperationClient<TContract extends ExecutableContract> = {
  readonly [K in keyof TContract]: OperationHandle<TContract[K]>;
};

export type RawRequestInit = Omit<RequestInit, 'signal'> & RequestOptions;

/** Requests outside the contract, with the same origin, credentials and cancellation. */
export interface RawClient {
  readonly get: (path: string, options?: RequestOptions) => Promise<Response>;
  readonly request: (path: string, init?: RawRequestInit) => Promise<Response>;
}
