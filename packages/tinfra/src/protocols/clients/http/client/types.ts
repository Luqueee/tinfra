import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { HttpContract, HttpInput, HttpOperation } from '../../../contracts/http';
import type { HttpStatusError } from './errors';
import type { HttpResponseParseError } from '../response';
import type { HttpValidationError } from '../validation';

export interface HttpClientOptions {
  readonly baseUrl: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly credentials?: HttpCredentials;
}

/** What the client sends to authenticate every request. */
export type HttpCredentials =
  | { readonly type: 'bearer'; readonly token: string }
  | {
      readonly type: 'api-key';
      readonly name: string;
      readonly value: string;
      readonly in: 'header';
    };

export type HttpRequestOptions = { readonly signal?: AbortSignal; readonly timeoutMs?: number };
export type CheckedOptions = HttpRequestOptions & { readonly validateRequest?: never };
export type SkipValidation = HttpRequestOptions & { readonly validateRequest: false };

type LocationInput<TInput> = {
  readonly [
    K in keyof TInput as TInput[K] extends StandardSchemaV1
      ? undefined extends StandardSchemaV1.InferInput<TInput[K]>
        ? never
        : K
      : never
  ]: TInput[K] extends StandardSchemaV1 ? StandardSchemaV1.InferInput<TInput[K]> : never;
} & {
  readonly [
    K in keyof TInput as TInput[K] extends StandardSchemaV1
      ? undefined extends StandardSchemaV1.InferInput<TInput[K]>
        ? K
        : never
      : never
  ]?: TInput[K] extends StandardSchemaV1 ? StandardSchemaV1.InferInput<TInput[K]> : never;
};
/** The locations that may be missing, which then say nothing about what a call needs. */
type UnsureLocation<TInput> = {
  readonly [K in keyof TInput]-?: {} extends Pick<TInput, K> ? K : never;
}[keyof TInput];
type DeclaredInput<TOperation> = TOperation extends {
  readonly input: infer TInput extends HttpInput;
}
  ? [UnsureLocation<TInput>] extends [never]
    ? {} extends LocationInput<TInput>
      ? LocationInput<TInput> | undefined
      : LocationInput<TInput>
    : never
  : undefined;
/** `undefined` for an operation without input, `never` for one whose type was widened. */
export type OperationInput<TOperation> = HttpOperation extends TOperation
  ? never
  : DeclaredInput<TOperation>;

export type CheckedArgs<I> = [I] extends [never]
  ? [input: never]
  : [I] extends [undefined]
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

type SchemaOutput<TSchema> = TSchema extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<TSchema>
  : undefined;
type StatusNumber<TStatus> = TStatus extends number
  ? TStatus
  : TStatus extends `${infer N extends number}`
    ? N
    : never;

export type OperationOutput<TOperation> = TOperation extends {
  readonly responses: infer TResponses;
}
  ? {
      [TStatus in keyof TResponses]: StatusNumber<TStatus> extends infer N extends number
        ? `${N}` extends `2${string}`
          ? SchemaOutput<TResponses[TStatus]>
          : never
        : never;
    }[keyof TResponses]
  : never;

type HttpResponseEvidence = {
  /** Declared response bodies are consumed; use body to inspect their captured text. */
  readonly response: Response;
  /** Undefined when no body was read, including a failed or oversized read. */
  readonly body: string | undefined;
};
type StatusResult<TStatus, TSchema> =
  StatusNumber<TStatus> extends infer N extends number
    ? `${N}` extends `2${string}`
      ? {
          readonly ok: true;
          readonly status: N;
          readonly data: SchemaOutput<TSchema>;
        } & HttpResponseEvidence
      : {
          readonly ok: false;
          readonly status: N;
          readonly data: SchemaOutput<TSchema>;
        } & HttpResponseEvidence
    : never;
export type HttpOperationResult<TOperation> = TOperation extends {
  readonly responses: infer TResponses;
}
  ? { [TStatus in keyof TResponses]: StatusResult<TStatus, TResponses[TStatus]> }[keyof TResponses]
  : never;

/** What `exchange` saw: the response and how both sides of the contract held. */
export type HttpExchange = HttpResponseEvidence & {
  readonly requestValidation: 'valid' | 'skipped' | 'not-applicable';
  readonly responseValidation:
    | { readonly ok: true; readonly data: unknown }
    | {
        readonly ok: false;
        readonly error: HttpValidationError | HttpResponseParseError | HttpStatusError;
      };
};

export type Assertable<R extends { readonly status: number }> = R & {
  /** Returns this result narrowed to `status`, or throws naming both statuses. */
  readonly expectStatus: <S extends R['status']>(status: S) => Extract<R, { readonly status: S }>;
};

/** Not callable: an operation named `then` stays a plain property. */
export interface HttpOperationHandle<TOperation extends HttpOperation> {
  /** Validated 2xx data; throws on anything else. */
  readonly call: (
    ...args: CheckedArgs<OperationInput<TOperation>>
  ) => Promise<OperationOutput<TOperation>>;
  /** Any declared status, validated. */
  readonly result: (
    ...args: CheckedArgs<OperationInput<TOperation>>
  ) => Promise<Assertable<HttpOperationResult<TOperation>>>;
  /** What was sent and received, without throwing on an unexpected response. */
  readonly exchange: (...args: ExchangeArgs<OperationInput<TOperation>>) => Promise<HttpExchange>;
}

/** One object with `call`, `result` and `exchange` per operation of the contract. */
export type HttpClient<TContract extends HttpContract = HttpContract> = {
  readonly [K in keyof TContract]: HttpOperationHandle<TContract[K]>;
};

export type RawRequestInit = Omit<RequestInit, 'signal'> & HttpRequestOptions;

/** Requests outside the contract, with the same origin, credentials and cancellation. */
export interface HttpRawClient {
  readonly get: (path: string, options?: HttpRequestOptions) => Promise<Response>;
  readonly request: (path: string, init?: RawRequestInit) => Promise<Response>;
}
