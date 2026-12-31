import { Effect, Result } from 'effect';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { HttpContract } from '../../../contracts/http';
import { HttpStatusError, isA, type ResponseFailure } from './errors';
import { HttpResponseParseError, readResponseBody, validateResponseBody } from '../response';
import { HttpValidationError } from '../validation';
import type {
  HttpOperationResult,
  HttpRawResult,
  HttpRequestOptions,
  OperationArguments,
  OperationOutput,
} from './types';

interface ResponseDeclaration {
  readonly response?: StandardSchemaV1 | undefined;
  readonly responses?: Readonly<Record<number, StandardSchemaV1 | undefined>> | undefined;
}

export type Send = (
  name: string,
  inputOrOptions?: unknown,
  maybeOptions?: HttpRequestOptions,
) => Effect.Effect<
  {
    operation: ResponseDeclaration;
    response: Response;
    requestValidation: HttpRawResult['requestValidation'];
  },
  unknown
>;

function isResponseError(error: unknown): error is ResponseFailure {
  return (
    isA(error, HttpValidationError) ||
    isA(error, HttpResponseParseError) ||
    isA(error, HttpStatusError)
  );
}

function validateResponse(operation: ResponseDeclaration, response: Response, declared: boolean) {
  let body: string | undefined;
  return Effect.gen(function* () {
    const validation = yield* Effect.result(
      Effect.gen(function* () {
        yield* Effect.try({
          try: () => {
            if (
              operation.responses !== undefined &&
              !Object.hasOwn(operation.responses, response.status)
            )
              throw new HttpStatusError(response);
            if (!declared && !response.ok) throw new HttpStatusError(response);
          },
          catch: (error) => error,
        });
        const schema = declared ? operation.responses?.[response.status] : operation.response;
        const responseBody = yield* Effect.tryPromise({
          try: () => readResponseBody(response, declared),
          catch: (error) => error,
        });
        body = responseBody;
        return yield* Effect.tryPromise({
          try: () => validateResponseBody(response, responseBody, schema, declared),
          catch: (error) => error,
        });
      }),
    );
    if (Result.isFailure(validation)) {
      if (!isResponseError(validation.failure)) return yield* Effect.fail(validation.failure);
      return { body, responseValidation: { ok: false as const, error: validation.failure } };
    }
    return { body, responseValidation: { ok: true as const, data: validation.success } };
  });
}

export async function executeRequest(
  sent: ReturnType<Send>,
  signal?: AbortSignal,
): Promise<HttpRawResult & { readonly declared: boolean }> {
  const program = Effect.gen(function* () {
    const { operation, response, requestValidation } = yield* sent;
    const declared = operation.responses !== undefined;
    const { body, responseValidation } = yield* validateResponse(operation, response, declared);
    return { response, body, requestValidation, responseValidation, declared };
  });
  return runAbortable(program, signal);
}

/** Runs one call, and ends with the reason of its signal once that aborts. */
export async function runAbortable<A>(
  program: Effect.Effect<A, unknown>,
  signal?: AbortSignal,
): Promise<A> {
  // Interrupting also ends a pending schema or a custom fetch that ignores the signal.
  const outcome = await Effect.runPromise(Effect.result(program), signal ? { signal } : {}).catch(
    (error: unknown) => {
      signal?.throwIfAborted();
      throw error;
    },
  );
  signal?.throwIfAborted();
  if (Result.isFailure(outcome)) throw outcome.failure;
  return outcome.success;
}

export function createRaw(send: Send) {
  return async function raw(
    name: string,
    inputOrOptions?: unknown,
    maybeOptions?: HttpRequestOptions,
  ): Promise<HttpRawResult> {
    const { response, body, requestValidation, responseValidation } = await executeRequest(
      send(name, inputOrOptions, maybeOptions),
    );
    return { response, body, requestValidation, responseValidation };
  };
}

export function createResult<TContract extends HttpContract>(send: Send) {
  function result<TKey extends keyof TContract & string>(
    name: TKey,
    ...args: OperationArguments<TContract[TKey]>
  ): Promise<HttpOperationResult<TContract[TKey]>>;
  async function result(
    name: string,
    inputOrOptions?: unknown,
    maybeOptions?: HttpRequestOptions,
  ): Promise<unknown> {
    const outcome = await executeRequest(send(name, inputOrOptions, maybeOptions));
    if (!outcome.responseValidation.ok) {
      if (!outcome.declared && outcome.responseValidation.error instanceof HttpStatusError) {
        return {
          ok: false,
          status: outcome.response.status,
          data: undefined,
          response: outcome.response,
          body: outcome.body,
        };
      }
      throw outcome.responseValidation.error;
    }
    return {
      ok: outcome.response.ok,
      status: outcome.response.status,
      data: outcome.responseValidation.data,
      response: outcome.response,
      body: outcome.body,
    };
  }
  return result;
}

export function createCall<TContract extends HttpContract>(send: Send) {
  function call<TKey extends keyof TContract & string>(
    name: TKey,
    ...args: OperationArguments<TContract[TKey]>
  ): Promise<OperationOutput<TContract[TKey]>>;
  async function call(
    name: string,
    inputOrOptions?: unknown,
    maybeOptions?: HttpRequestOptions,
  ): Promise<unknown> {
    const outcome = await executeRequest(send(name, inputOrOptions, maybeOptions));
    if (!outcome.responseValidation.ok) throw outcome.responseValidation.error;
    if (!outcome.response.ok)
      throw new HttpStatusError(outcome.response, outcome.responseValidation.data);
    return outcome.responseValidation.data;
  }
  return call;
}
