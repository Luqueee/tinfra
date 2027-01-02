import { Effect, Result } from 'effect';
import type { HttpOperation } from '../../../contracts/http';
import { HttpStatusError, type ResponseFailure } from './errors';
import { HttpResponseParseError, readResponseBody, validateResponseBody } from '../response';
import { HttpValidationError } from '../validation';
import type { HttpExchange } from './types';

export type Sent = Effect.Effect<
  {
    operation: HttpOperation;
    response: Response;
    requestValidation: HttpExchange['requestValidation'];
  },
  unknown
>;

function isResponseError(error: unknown): error is ResponseFailure {
  return (
    HttpValidationError.is(error) || HttpResponseParseError.is(error) || HttpStatusError.is(error)
  );
}

function validateResponse(operation: HttpOperation, response: Response) {
  let body: string | undefined;
  return Effect.gen(function* () {
    const validation = yield* Effect.result(
      Effect.gen(function* () {
        yield* Effect.try({
          try: () => {
            if (!Object.hasOwn(operation.responses, response.status))
              throw new HttpStatusError(response);
          },
          catch: (error) => error,
        });
        const schema = operation.responses[response.status];
        const responseBody = yield* Effect.tryPromise({
          try: () => readResponseBody(response),
          catch: (error) => error,
        });
        body = responseBody;
        return yield* Effect.tryPromise({
          try: () => validateResponseBody(response, responseBody, schema),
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

export async function executeRequest(sent: Sent, signal?: AbortSignal): Promise<HttpExchange> {
  const program = Effect.gen(function* () {
    const { operation, response, requestValidation } = yield* sent;
    const { body, responseValidation } = yield* validateResponse(operation, response);
    return { response, body, requestValidation, responseValidation };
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

export function statusMismatch(expected: readonly string[], actual: number): string {
  return `expected HTTP ${expected.join(' or ') || '2xx'}, got ${actual}`;
}

/** A validated branch with `expectStatus`, shared by called and observed exchanges. */
export function assertable<R extends { readonly status: number }>(branch: R, subject: string) {
  const result = {
    ...branch,
    expectStatus(status: number) {
      if (branch.status === status) return result;
      // A bodiless copy: printing the failure must not show headers, URL or payload.
      const error = new HttpStatusError(new Response(null, { status: branch.status }));
      error.message = `${subject}: ${statusMismatch([String(status)], branch.status)}`;
      throw error;
    },
  };
  return result;
}
