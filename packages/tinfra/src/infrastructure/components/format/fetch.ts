import { createHash } from 'node:crypto';
import { copyFile, mkdir, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ComponentError, componentError } from '../errors';
import type { ComponentSource, ComponentSourceContext } from '../model';

export interface Input {
  readonly size: number;
  readonly sha256: string;
}

const boundCodes = new Set(['limit_exceeded', 'lock_drift']);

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
  readonly component: { readonly id: string; readonly source: ComponentSource };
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

export function isOffline(option?: boolean): boolean {
  return option === true || process.env['TINFRA_OFFLINE'] === '1';
}

/** Offline, only local sources are called. */
export function checkNetwork(offline: boolean, component: Request['component'], identity?: string) {
  if (!offline || component.source.local === true) return;
  const wanted = identity === undefined ? '' : ` for identity ${identity}`;
  throw componentError('offline_missing', `Offline and the source needs the network${wanted}`, {
    component: component.id,
  });
}

/**
 * Streams one artifact, hashing and bounding it; the stream is cancelled on failure. `signal`
 * stops this fetch, on top of the signal the source sees in `context`.
 */
export async function fetchArtifact(
  context: ComponentSourceContext,
  request: Request,
  signal: AbortSignal = context.signal,
): Promise<Input> {
  const { component, from } = request;
  signal.throwIfAborted();
  try {
    const pending = component.source.fetch({ name: from }, context);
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
    throw componentError('input_failed', 'The source cannot deliver the artifact', {
      component: component.id,
      file: from,
      cause,
    });
  }
}

export interface StagedInput extends Input {
  readonly from: string;
}

export interface Staging {
  readonly component: Request['component'] & {
    readonly files: readonly { readonly path: string; readonly from: string }[];
  };
  readonly input: StagedInput;
  /** The directory whose `files/` receives the content. */
  readonly directory: string;
}

/** Fetches one locked input into every path that uses it. */
export async function stageInput(
  context: ComponentSourceContext,
  { component, input, directory }: Staging,
  signal?: AbortSignal,
) {
  const { from } = input;
  const [first, ...copies] = component.files
    .filter((file) => file.from === from)
    .map((file) => join(directory, 'files', file.path));
  if (first === undefined) return;
  const drift = () =>
    componentError('lock_drift', 'Input differs from components.lock', {
      component: component.id,
      file: from,
    });
  await mkdir(dirname(first), { recursive: true });
  const handle = await open(first, 'wx');
  try {
    const request = {
      component,
      from,
      bound: { bytes: input.size, exceeded: drift },
      sink: (chunk: Uint8Array) => handle.writeFile(chunk),
    };
    const actual = await fetchArtifact(context, request, signal);
    if (actual.size !== input.size || actual.sha256 !== input.sha256) throw drift();
  } finally {
    await handle.close();
  }
  for (const copy of copies) {
    await mkdir(dirname(copy), { recursive: true });
    await copyFile(first, copy);
  }
}
