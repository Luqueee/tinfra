import type { Outcome, TransportCode, TransportError } from './outcome';

const CODES: readonly TransportCode[] = ['timeout', 'connection_refused', 'connection_lost', 'dns'];
const PLAIN = ['accepted', 'refused', 'cancelled', 'unclassified'] as const;
const PHASES: readonly NonNullable<TransportError['phase']>[] = [
  'dns',
  'connect',
  'before_response',
];

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && key in value
    ? Reflect.get(value, key)
    : undefined;
}

/**
 * A mark is believed only when it says something that a check can read. It is copied, so that no
 * getter of the author's value runs again.
 */
function markOf(value: unknown): Outcome | undefined {
  const mark = field(value, '~outcome');
  const label = field(mark, 'label');
  if (typeof label !== 'string') return undefined;
  const kind = field(mark, 'kind');
  if (kind === 'crashed') {
    const failedDependency = field(mark, 'failedDependency');
    if (typeof failedDependency !== 'boolean') return undefined;
    return { kind, label, failedDependency };
  }
  if (kind === 'transport') {
    const said = field(mark, 'code');
    const code = CODES.find((one) => one === said);
    return code && { kind, label, code };
  }
  const plain = PLAIN.find((one) => one === kind);
  return plain && { kind: plain, label };
}

/**
 * The `Response` that a value is, or holds as `response`. A typed client answers with an object
 * that has it, and the error that it throws has it in the same place.
 */
export function responseOf(value: unknown): Response | undefined {
  try {
    if (value instanceof Response) return value;
    const held = field(value, 'response');
    return held instanceof Response ? held : undefined;
  } catch {
    return undefined;
  }
}

const unmarked = (threw: boolean): Outcome =>
  threw ? { kind: 'unclassified', label: 'threw' } : { kind: 'accepted', label: 'got ok' };

function byStatus(response: Response | undefined, threw: boolean): Outcome {
  // With an `ok` status, what went wrong is in the error: a body that is not valid, for example.
  if (!response || (threw && response.ok)) return unmarked(threw);
  const { ok, status } = response;
  const label = `got ${status}`;
  if (ok) return { kind: 'accepted', label };
  if (status < 500) return { kind: 'refused', label };
  return { kind: 'crashed', failedDependency: status >= 502 && status <= 504, label };
}

/**
 * Reads what one call returned or threw, the same way for every check. It never throws: a getter
 * or a trap that does would hide the value that was thrown.
 */
export function outcomeOf(value: unknown, threw: boolean): Outcome {
  return judged(value, threw, () => responseOf(value));
}

/** `response` is asked for only when no mark answers first. */
function judged(value: unknown, threw: boolean, response: () => Response | undefined): Outcome {
  try {
    return markOf(value) ?? byStatus(response(), threw);
  } catch {
    return {
      kind: 'unclassified',
      label: threw ? 'threw' : 'returned a value that cannot be read',
    };
  }
}

/** An adapter may not say how far the call got, but what it says must be in the contract. */
function phased(value: Error): boolean {
  if (!('phase' in value)) return true;
  const said = value.phase;
  return PHASES.some((one) => one === said);
}

/** Whether a value is the adapter's own error for a call that got no response. */
export function isTransportError(value: unknown): value is TransportError {
  try {
    const mark = markOf(value);
    return (
      mark?.kind === 'transport' &&
      value instanceof Error &&
      field(value, 'code') === mark.code &&
      'cause' in value &&
      phased(value)
    );
  } catch {
    return false;
  }
}

/** Frees the connection without cutting an application that is still answering. */
async function drain(response: Response): Promise<void> {
  if (response.bodyUsed) return;
  await response.arrayBuffer().catch((error: unknown) => {
    // A crash stays a crash when its body does not arrive.
    if (response.status < 500) throw error;
  });
}

/**
 * What a returned value says, with the body of its `Response` consumed. It is judged first, from
 * one reading of `response`: a getter may answer otherwise once the body is gone.
 */
export async function received(value: unknown) {
  const response = responseOf(value);
  const outcome = judged(value, false, () => response);
  if (response) await drain(response);
  return { outcome, response };
}
