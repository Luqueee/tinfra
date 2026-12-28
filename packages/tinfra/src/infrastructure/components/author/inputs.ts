import { createHash } from 'node:crypto';
import { ComponentError, componentError } from '../errors';
import type { Limits } from '../format/paths';
import type { ComponentEvent } from '../model';
import type { Declared } from './declaration';

export interface Session {
  readonly cwd: string;
  readonly root: string;
  readonly defaultRoot: boolean;
  readonly signal: AbortSignal;
  readonly limits: Limits;
  readonly emit: (type: ComponentEvent['type'], id: string) => void;
}

export interface Input {
  readonly size: number;
  readonly sha256: string;
}

const boundCodes = new Set(['limit-exceeded', 'lock-drift']);

function ignore() {}

/** Settles with `signal.reason` even when the source ignores the signal. */
function abortable<A>(pending: Promise<A>, signal: AbortSignal): Promise<A> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export interface Bound {
  readonly bytes: number;
  readonly exceeded: () => ComponentError;
}

export interface Request {
  readonly component: Declared;
  readonly from: string;
  readonly bound: Bound;
  readonly sink?: (chunk: Uint8Array) => Promise<unknown>;
}

async function drain(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  { bound, sink }: Request,
  signal: AbortSignal,
): Promise<Input> {
  const hash = createHash('sha256');
  let size = 0;
  for (;;) {
    const next = await abortable(reader.read(), signal);
    signal.throwIfAborted();
    if (next.done) return { size, sha256: hash.digest('hex') };
    size += next.value.byteLength;
    if (size > bound.bytes) throw bound.exceeded();
    hash.update(next.value);
    await sink?.(next.value);
  }
}

/** Streams one artifact, hashing and bounding it; the stream is cancelled on failure. */
export async function fetchArtifact(session: Session, request: Request): Promise<Input> {
  const { component, from } = request;
  const { signal, cwd } = session;
  signal.throwIfAborted();
  try {
    const pending = component.source.fetch({ name: from }, { cwd, signal });
    const stream = await abortable(pending, signal).catch((error: unknown) => {
      // A source that ignores the signal may still open a stream later.
      void pending.then((late) => late.cancel()).catch(ignore);
      throw error;
    });
    const reader = stream.getReader();
    return await drain(reader, request, signal).catch((error: unknown) => {
      void reader.cancel().catch(ignore);
      throw error;
    });
  } catch (cause) {
    signal.throwIfAborted();
    // Only the size bound is ours; a source's own error stays in `cause`.
    if (cause instanceof ComponentError && boundCodes.has(cause.code)) throw cause;
    throw componentError('input-failed', 'The source cannot deliver the artifact', {
      component: component.id,
      file: from,
      cause,
    });
  }
}
