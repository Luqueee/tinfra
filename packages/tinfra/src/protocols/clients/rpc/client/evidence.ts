import { StreamCallError, UnaryCallError } from './errors';
import type { EndedBy, Metadata, StreamStatus, UnaryResult, UnaryStatus } from './model';

/** The gRPC status codes by name, so that reading one does not load the transport. */
export const status = {
  OK: 0,
  CANCELLED: 1,
  UNKNOWN: 2,
  INVALID_ARGUMENT: 3,
  DEADLINE_EXCEEDED: 4,
  NOT_FOUND: 5,
  ALREADY_EXISTS: 6,
  PERMISSION_DENIED: 7,
  RESOURCE_EXHAUSTED: 8,
  FAILED_PRECONDITION: 9,
  ABORTED: 10,
  OUT_OF_RANGE: 11,
  UNIMPLEMENTED: 12,
  INTERNAL: 13,
  UNAVAILABLE: 14,
  DATA_LOSS: 15,
  UNAUTHENTICATED: 16,
} as const;

const names = new Map<number, string>(Object.entries(status).map(([name, code]) => [code, name]));
const nameOf = (code: number) => names.get(code) ?? String(code);

const refusals = new Set<number>([
  status.INVALID_ARGUMENT,
  status.NOT_FOUND,
  status.ALREADY_EXISTS,
  status.PERMISSION_DENIED,
  status.FAILED_PRECONDITION,
  status.ABORTED,
  status.OUT_OF_RANGE,
  status.UNAUTHENTICATED,
]);

/**
 * How the checks read a call: the `Outcome` of `protocols/checks`, written out so that this client
 * does not depend on the checks.
 */
export type GrpcOutcome = { readonly label: string } & (
  | { readonly kind: 'accepted' | 'refused' | 'cancelled' | 'unclassified' }
  | { readonly kind: 'crashed'; readonly failedDependency: boolean }
  | { readonly kind: 'transport'; readonly code: 'timeout' }
);

export interface Ending {
  readonly status: UnaryStatus;
  readonly headers: Metadata;
  readonly trailers: Metadata;
  readonly endedBy?: EndedBy;
}

// A deadline timer may fire a little early, and the server may report the same expiry first.
const timerPrecisionMs = 10;

/** Whether the caller's signal or this call's own deadline ended it; the code stays as it came. */
export function endedBy(
  code: number,
  call: { readonly cancelled: boolean; readonly deadlineAt: number | undefined },
): { readonly endedBy?: EndedBy } {
  if (call.cancelled && code === status.CANCELLED) return { endedBy: 'caller' };
  const expired =
    call.deadlineAt !== undefined && performance.now() >= call.deadlineAt - timerPrecisionMs;
  return expired && code === status.DEADLINE_EXCEEDED ? { endedBy: 'deadline' } : {};
}

function outcomeOf(ending: Ending, decoded: boolean): GrpcOutcome {
  const { status: got, trailers } = ending;
  const label = `got gRPC ${nameOf(got.code)}`;
  if (ending.endedBy === 'caller') return { kind: 'cancelled', label: 'cancelled' };
  if (ending.endedBy === 'deadline')
    return { kind: 'transport', code: 'timeout', label: 'transport timeout' };
  if (got.code === status.OK) {
    return decoded
      ? { kind: 'accepted', label }
      : { kind: 'unclassified', label: `${label} without a decodable message` };
  }
  if (refusals.has(got.code)) return { kind: 'refused', label };
  if (got.code === status.RESOURCE_EXHAUSTED) {
    // The client adds no trailers to a status of its own: without them the work may be done.
    return Object.keys(trailers).length
      ? { kind: 'refused', label }
      : { kind: 'unclassified', label: `${label} without trailers` };
  }
  const failedDependency = got.code === status.UNAVAILABLE || got.code === status.DEADLINE_EXCEEDED;
  return { kind: 'crashed', failedDependency, label };
}

/** The error of an assertion on a code: names and codes only, never a payload or a status text. */
function mismatch<E extends Error>(
  error: E,
  operation: string,
  codes: { readonly expected: number; readonly got: string },
  outcome: GrpcOutcome,
): E {
  error.message = `${operation}: expected gRPC ${nameOf(codes.expected)}, got ${codes.got}`;
  Reflect.defineProperty(error, '~outcome', {
    value: outcome.kind === 'accepted' ? { kind: 'unclassified', label: outcome.label } : outcome,
  });
  return error;
}

export interface Body {
  readonly data?: unknown;
  readonly error?: Error;
  readonly decodeError?: Error;
}

/** The evidence of a unary call, with what the checks and `expectCode` read from it. */
export function unaryResult<T>(operation: string, ending: Ending, body: Body): UnaryResult<T>;
export function unaryResult(operation: string, ending: Ending, body: Body): object {
  const outcome = outcomeOf(ending, body.data !== undefined);
  const result = {
    ...ending,
    ...body,
    '~outcome': outcome,
    expectCode(code: number) {
      const missing = code === status.OK && body.error !== undefined;
      if (ending.status.code === code && !missing) return result;
      const got =
        ending.status.code === code ? 'OK without a decodable message' : nameOf(ending.status.code);
      // The error is built from what the result already is.
      const error = new UnaryCallError(unaryResult(operation, ending, body));
      throw mismatch(error, operation, { expected: code, got }, outcome);
    },
  };
  return result;
}

/** How a stream ended, with what the checks and `expectCode` read from it. */
export function streamStatus(operation: string, ending: Ending, decoded: boolean): StreamStatus;
export function streamStatus(operation: string, ending: Ending, decoded: boolean): object {
  const outcome = outcomeOf(ending, decoded);
  const result = {
    ...ending,
    '~outcome': outcome,
    expectCode(code: number) {
      if (ending.status.code === code) return result;
      const error = new StreamCallError(ending.status, ending.trailers);
      const got = nameOf(ending.status.code);
      throw mismatch(error, operation, { expected: code, got }, outcome);
    },
  };
  return result;
}

/** What reading or finishing a failed stream throws. */
export function streamError(ended: StreamStatus, cause: unknown): StreamCallError {
  const error = new StreamCallError(ended.status, ended.trailers, cause);
  Reflect.defineProperty(error, '~outcome', { value: Reflect.get(ended, '~outcome') });
  return error;
}

/** What `call` rejects with. */
export function unaryError(result: UnaryResult<unknown>): UnaryCallError {
  const error = new UnaryCallError(result);
  Reflect.defineProperty(error, '~outcome', { value: Reflect.get(result, '~outcome') });
  return error;
}
