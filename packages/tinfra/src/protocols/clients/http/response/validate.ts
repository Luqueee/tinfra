import type { StandardSchemaV1 } from '@standard-schema/spec';
import { HttpResponseParseError } from './errors';
import { checkJsonNumbers } from './numbers';
import { HttpValidationError, validate } from '../validation';

const MAX_RESPONSE_BYTES = 1024 * 1024;

export async function readResponseBody(response: Response): Promise<string> {
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let body = '';
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return body + decoder.decode();
      size += chunk.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new HttpValidationError('response', [
          { message: 'Response body exceeds 1048576 bytes' },
        ]);
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function checkJsonMediaType(response: Response): void {
  const mediaType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (
    mediaType !== 'application/json' &&
    !(mediaType?.startsWith('application/') && mediaType.endsWith('+json'))
  ) {
    throw new HttpValidationError('response', [
      { message: 'Expected a JSON response content type' },
    ]);
  }
}

/** One complete JSON document whose numbers survive the trip through `number`. */
export function parseJsonBody(
  body: string,
  phase: 'request' | 'response',
  onSyntax: () => Error,
): unknown {
  checkJsonNumbers(body, phase);
  try {
    return JSON.parse(body, (_key, item: unknown) => {
      if (
        typeof item === 'number' &&
        (!Number.isFinite(item) || (Number.isInteger(item) && !Number.isSafeInteger(item)))
      )
        throw new HttpValidationError(phase, [{ message: 'Unsafe JSON number' }]);
      return item;
    });
  } catch (cause) {
    if (cause instanceof SyntaxError) throw onSyntax();
    throw cause;
  }
}

export async function validateResponseBody(
  response: Response,
  body: string,
  schema: StandardSchemaV1 | undefined,
): Promise<unknown> {
  if (schema !== undefined) checkJsonMediaType(response);
  if (schema === undefined) {
    if (body !== '')
      throw new HttpValidationError('response', [{ message: 'Expected an empty response body' }]);
    return undefined;
  }
  const value = parseJsonBody(body, 'response', () => new HttpResponseParseError(response));
  return validate(schema, value, 'response');
}
