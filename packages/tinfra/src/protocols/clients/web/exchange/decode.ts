import type { StandardSchemaV1 } from '@standard-schema/spec';
import { assertable, HttpStatusError } from '../../http';
import { HttpResponseParseError, parseJsonBody, validateResponseBody } from '../../http/response';
import { HttpValidationError, validate } from '../../http/validation';
import type { ExchangeEnd } from '../driver';
import type { WebOperation } from './types';

/** What one exchange is validated against. */
export interface Contract {
  readonly subject: string;
  readonly operation: WebOperation;
  readonly requestBody?: StandardSchemaV1;
}

function classification({ status, source }: ExchangeEnd) {
  const revalidated = source === 'revalidated' ? 304 : undefined;
  return { status, source, networkStatus: source === 'network' ? status : revalidated };
}

/** Status and provenance alone: no body was collected. */
export const metadata = (end: ExchangeEnd) => classification(end);

function text(bytes: Uint8Array | undefined, maxBytes: number): string {
  // A missing body is not an empty one, and a prefix is never validated.
  if (bytes === undefined) throw new Error('observe: the body was not collected');
  if (bytes.byteLength > maxBytes) throw new Error(`observe: the body exceeds ${maxBytes} bytes`);
  return new TextDecoder().decode(bytes);
}

async function observedRequest(schema: StandardSchemaV1 | undefined, body: () => string) {
  if (!schema) return {};
  const value = parseJsonBody(body(), 'request', () => {
    const issues = [{ message: 'Observed request body is not valid JSON' }];
    return new HttpValidationError('request', issues);
  });
  return { body: await validate(schema, value, 'request') };
}

async function branch(contract: Contract, end: ExchangeEnd, maxBytes: number) {
  const { operation, requestBody, subject } = contract;
  if (end.source === 'unknown')
    throw new Error(
      "observe: the browser did not prove where the response came from; use capture: 'metadata'",
    );
  const { status, responseContentType: type } = end;
  // A bodiless stand-in: the decoder reads the media type, and failures must show nothing else.
  const response = new Response(null, {
    status,
    headers: type === undefined ? {} : { 'content-type': type },
  });
  if (!Object.hasOwn(operation.responses, status)) throw new HttpStatusError(response);
  const data = await validateResponseBody(
    response,
    text(end.responseBody, maxBytes),
    operation.responses[status],
  );
  const request = await observedRequest(requestBody, () => text(end.requestBody, maxBytes));
  const ok = status >= 200 && status < 300;
  return assertable({ ...classification(end), ok, data, request }, subject);
}

/** The validated branch of the declared status, as the HTTP client decodes it. */
export async function decode(contract: Contract, end: ExchangeEnd, maxBytes: number) {
  try {
    return await branch(contract, end, maxBytes);
  } catch (error) {
    // Not an assignment: an error of the author's schema may be frozen.
    if (
      HttpValidationError.is(error) ||
      HttpStatusError.is(error) ||
      HttpResponseParseError.is(error)
    )
      Reflect.set(error, 'message', `${contract.subject}: ${error.message}`);
    throw error;
  }
}
