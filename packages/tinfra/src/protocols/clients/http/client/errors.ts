import { tagError, TinfraError } from '../../../../runtime/errors';
import type { Classified, Outcome, TransportCode, TransportError } from '../../../checks';
import { HttpResponseParseError } from '../response';
import { HttpValidationError } from '../validation';

export class HttpStatusError extends TinfraError {
  static {
    tagError(this, 'HttpStatusError');
  }

  declare readonly code: 'http_status';
  readonly response: Response;
  readonly data: unknown;

  constructor(response: Response, data?: unknown) {
    super('http_status', `HTTP request failed with status ${response.status}`);
    this.name = 'HttpStatusError';
    this.response = response;
    this.data = data;
  }
}

// What Node (on the cause of its `TypeError`) and Bun (on the `TypeError` itself) report when a
// request got no response. Anything else is not told apart.
/** How far a request without a response is known to have got. */
type Phase = 'dns' | 'connect' | 'before_response';

// A reset or an expired header timeout says nothing about what the other side read.
const nativeFailures = new Map<unknown, readonly [TransportCode, Phase]>([
  ['ECONNREFUSED', ['connection_refused', 'connect']],
  ['ECONNRESET', ['connection_lost', 'before_response']],
  ['UND_ERR_SOCKET', ['connection_lost', 'before_response']],
  ['ENOTFOUND', ['dns', 'dns']],
  ['EAI_AGAIN', ['dns', 'dns']],
  ['ETIMEDOUT', ['timeout', 'before_response']],
  ['UND_ERR_CONNECT_TIMEOUT', ['timeout', 'connect']],
  ['UND_ERR_HEADERS_TIMEOUT', ['timeout', 'before_response']],
  ['UND_ERR_BODY_TIMEOUT', ['timeout', 'before_response']],
]);

/** The error of a request that got no response. The subject never holds a URL or a payload. */
export function transportError(
  code: TransportCode,
  cause: unknown,
  subject: string,
  phase: Phase,
): TransportError {
  return Object.assign(new Error(`${subject}: transport ${code}`, { cause }), {
    name: 'TransportError',
    code,
    cause,
    phase,
    '~outcome': { kind: 'transport', code, label: `transport ${code}` } as const,
  });
}

function codeOf(value: unknown): unknown {
  return typeof value === 'object' && value !== null && 'code' in value ? value.code : undefined;
}

/** `instanceof` for a thrown value, whose traps must not replace it with an error of their own. */
export function isA<T>(value: unknown, type: abstract new (...args: never[]) => T): value is T {
  try {
    return value instanceof type;
  } catch {
    return false;
  }
}

function nativeFailure(error: unknown) {
  if (!isA(error, TypeError)) return undefined;
  try {
    return nativeFailures.get(codeOf(error) ?? codeOf(error.cause));
  } catch {
    // A getter of a custom fetch: what it threw stays what the call fails with.
    return undefined;
  }
}

/** What `fetch` threw, as a transport error when the runtime says which one it was. */
export function fetchFailure(error: unknown, subject: string): unknown {
  const failed = nativeFailure(error);
  return failed === undefined ? error : transportError(failed[0], error, subject, failed[1]);
}

/** A status whose response broke: a crash from 500 up, and never a refusal or a success. */
export function brokenResponse(status: number): Outcome {
  const label = `HTTP ${status}`;
  return status >= 500
    ? { kind: 'crashed', failedDependency: status >= 502 && status <= 504, label }
    : { kind: 'unclassified', label };
}

/**
 * Writes on an error of this client how the checks read it. False, with nothing written, when it
 * cannot hold that: it refuses it, or it already tells of another response.
 */
export function classify(error: unknown, outcome: Outcome): boolean {
  if (typeof error !== 'object' || error === null) return false;
  try {
    return (
      !Object.hasOwn(error, '~outcome') &&
      Reflect.defineProperty(error, '~outcome', { value: outcome })
    );
  } catch {
    return false;
  }
}

export type ResponseFailure = HttpValidationError | HttpResponseParseError | HttpStatusError;

function renewed(error: ResponseFailure, response: Response): ResponseFailure {
  if (isA(error, HttpStatusError)) return new HttpStatusError(response);
  if (isA(error, HttpResponseParseError)) return new HttpResponseParseError(response, error);
  return new HttpValidationError('response', error.issues);
}

/**
 * The error that reports a broken response: `thrown` itself, or a new one of its class when it
 * cannot say how this response ended. A custom stream or schema may fail two responses with one
 * object, or with a frozen one.
 */
export function classified(
  thrown: ResponseFailure,
  outcome: Outcome,
  response: Response,
): ResponseFailure {
  if (classify(thrown, outcome)) return thrown;
  const fresh = renewed(thrown, response);
  classify(fresh, outcome);
  return fresh;
}

/** A response that failed with a value this client did not make, and so never writes to. */
export function responseError(
  cause: unknown,
  outcome: Outcome,
  subject: string,
): Error & Classified {
  return Object.assign(new Error(`${subject}: ${outcome.label}: the response failed`, { cause }), {
    name: 'ResponseError',
    '~outcome': outcome,
  });
}

export interface Attempt {
  /** Ends the call: its owner, its caller or its own deadline. */
  readonly signal: AbortSignal | undefined;
  /** The deadline of this call alone, which is a transport failure and no cancellation. */
  readonly deadline: AbortSignal | undefined;
}

/** How far a call got when it failed. */
export interface Reached {
  /** Whether the request was handed to `fetch`. */
  sent: boolean;
  /** The status of the response, once it arrived. */
  status?: number;
}

/** A status that arrived is never lost, and a value this client did not make is never written to. */
function interrupted(
  error: unknown,
  outcome: Outcome,
  subject: string,
  deadlineReason: unknown,
): unknown {
  // The reason of an expired deadline was made for this call, so it may carry the outcome itself.
  const own = error === deadlineReason && classify(error, outcome);
  return own ? error : responseError(error, outcome, subject);
}

function isDeadline(signal?: AbortSignal, deadline?: AbortSignal): boolean {
  return deadline?.aborted === true && signal?.reason === deadline.reason;
}

/**
 * What a call fails with. The reason of its owner or caller is kept. Its own deadline is a
 * transport failure only for a request that was sent and got no response; after a status arrived,
 * nothing is.
 */
export function callFailure(
  error: unknown,
  { signal, deadline }: Attempt,
  subject: string,
  { sent, status }: Reached,
): unknown {
  const expired = isDeadline(signal, deadline);
  if (!expired && signal?.aborted === true) return error;
  if (status === undefined)
    return expired && sent ? transportError('timeout', error, subject, 'before_response') : error;
  const deadlineReason: unknown = expired ? signal?.reason : undefined;
  return interrupted(error, brokenResponse(status), subject, deadlineReason);
}
