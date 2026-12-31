import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { HttpContract, HttpInput } from '../../../contracts/http';
import type { HttpStatusError } from './errors';
import type { HttpResponseParseError } from '../response';
import type { HttpValidationError } from '../validation';

export interface HttpClientOptions<TContract extends HttpContract = HttpContract> {
  readonly baseUrl: string;
  readonly contract?: TContract;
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

export interface HttpRequestOptions {
  readonly signal?: AbortSignal;
  readonly validateRequest?: boolean;
}

type ParamsInput<TOperation> = TOperation extends {
  readonly params: infer TSchema extends StandardSchemaV1;
}
  ? StandardSchemaV1.InferInput<TSchema>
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
  : TOperation extends { readonly response: infer TSchema extends StandardSchemaV1 }
    ? StandardSchemaV1.InferOutput<TSchema>
    : never;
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
export type OperationInput<TOperation> = TOperation extends {
  readonly input: infer TInput extends HttpInput;
}
  ? {} extends LocationInput<TInput>
    ? LocationInput<TInput> | undefined
    : LocationInput<TInput>
  : undefined;
export type OperationArguments<TOperation> = HttpContract[string] extends TOperation
  ? [input: never]
  : [TOperation] extends [{ readonly params: StandardSchemaV1 }]
    ? [input: ParamsInput<TOperation>, options?: HttpRequestOptions]
    : TOperation extends { readonly input: infer TInput }
      ? {
          [K in keyof TInput]-?: {} extends Pick<TInput, K> ? K : never;
        }[keyof TInput] extends never
        ? {} extends LocationInput<TInput>
          ? [input?: LocationInput<TInput>, options?: HttpRequestOptions]
          : [input: LocationInput<TInput>, options?: HttpRequestOptions]
        : [input: never]
      : 'params' extends keyof TOperation
        ? [TOperation] extends [{ readonly params?: never }]
          ? [options?: HttpRequestOptions]
          : [input: never]
        : [options?: HttpRequestOptions];

type SchemaOutput<TSchema> = TSchema extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<TSchema>
  : undefined;
type StatusNumber<TStatus> = TStatus extends number
  ? TStatus
  : TStatus extends `${infer N extends number}`
    ? N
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
  : (
      | { readonly ok: true; readonly status: number; readonly data: OperationOutput<TOperation> }
      | { readonly ok: false; readonly status: number; readonly data: undefined }
    ) &
      HttpResponseEvidence;

export type HttpRawResult = HttpResponseEvidence & {
  readonly requestValidation: 'valid' | 'skipped' | 'not-applicable';
  readonly responseValidation:
    | { readonly ok: true; readonly data: unknown }
    | {
        readonly ok: false;
        readonly error: HttpValidationError | HttpResponseParseError | HttpStatusError;
      };
};

export interface HttpClient<TContract extends HttpContract = HttpContract> {
  readonly get: (path: string, options?: HttpRequestOptions) => Promise<Response>;
  readonly call: <TKey extends keyof TContract & string>(
    name: TKey,
    ...args: OperationArguments<TContract[TKey]>
  ) => Promise<OperationOutput<TContract[TKey]>>;
  readonly result: <TKey extends keyof TContract & string>(
    name: TKey,
    ...args: OperationArguments<TContract[TKey]>
  ) => Promise<HttpOperationResult<TContract[TKey]>>;
  readonly raw: {
    <TKey extends keyof TContract & string>(
      name: TKey,
      ...args: OperationArguments<TContract[TKey]>
    ): Promise<HttpRawResult>;
    <TKey extends keyof TContract & string>(
      name: TContract[TKey] extends { readonly input: HttpInput } ? TKey : never,
      input: { path?: unknown; query?: unknown; headers?: unknown; body?: unknown },
      options: HttpRequestOptions & { readonly validateRequest: false },
    ): Promise<HttpRawResult>;
  };
}
