import type { Outcome, TransportCode, TransportError } from './outcome';

const CODES: readonly string[] = [
  'timeout',
  'connection_refused',
  'connection_lost',
  'dns',
] satisfies readonly TransportCode[];

/** Whether a mark of this kind says all that a check reads from it. */
function complete(kind: unknown, mark: object): boolean {
  if (kind === 'crashed') {
    return 'failedDependency' in mark && typeof mark.failedDependency === 'boolean';
  }
  if (kind === 'transport') {
    return 'code' in mark && typeof mark.code === 'string' && CODES.includes(mark.code);
  }
  return ['accepted', 'refused', 'cancelled', 'unclassified'].includes(String(kind));
}

/** A mark is believed only when it says something that a check can read. */
function isOutcome(mark: unknown): mark is Outcome {
  if (typeof mark !== 'object' || mark === null || !('kind' in mark) || !('label' in mark)) {
    return false;
  }
  return typeof mark.label === 'string' && complete(mark.kind, mark);
}

function markOf(value: unknown): Outcome | undefined {
  if (typeof value !== 'object' || value === null || !('~outcome' in value)) return undefined;
  const mark = value['~outcome'];
  return isOutcome(mark) ? mark : undefined;
}

/**
 * The `Response` that a value is, or holds as `response`. A typed client answers with an object
 * that has it, and the error that it throws has it in the same place.
 */
export function responseOf(value: unknown): Response | undefined {
  if (value instanceof Response) return value;
  if (typeof value !== 'object' || value === null || !('response' in value)) return undefined;
  return value.response instanceof Response ? value.response : undefined;
}

/** Reads what one call returned or threw, the same way for every check. */
export function outcomeOf(value: unknown, threw: boolean): Outcome {
  const mark = markOf(value);
  if (mark) return mark;
  const response = responseOf(value);
  // With an `ok` status, what went wrong is in the error: a body that is not valid, for example.
  if (!response || (threw && response.ok)) {
    return threw ? { kind: 'unclassified', label: 'threw' } : { kind: 'accepted', label: 'got ok' };
  }
  const { ok, status } = response;
  const label = `got ${status}`;
  if (ok) return { kind: 'accepted', label };
  if (status < 500) return { kind: 'refused', label };
  return { kind: 'crashed', failedDependency: status >= 502 && status <= 504, label };
}

/** Whether a thrown value is the adapter's own error for a call that got no response. */
export function isTransportError(value: unknown): value is TransportError {
  const mark = markOf(value);
  return (
    mark?.kind === 'transport' &&
    value instanceof Error &&
    'code' in value &&
    value.code === mark.code &&
    'cause' in value
  );
}

/** Frees the connection without cutting an application that is still answering. */
export async function drain(response: Response): Promise<void> {
  if (response.bodyUsed) return;
  await response.arrayBuffer().catch((error: unknown) => {
    // A crash stays a crash when its body does not arrive.
    if (response.status < 500) throw error;
  });
}
