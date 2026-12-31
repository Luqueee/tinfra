import { Effect } from 'effect';
import { componentError } from '../errors';
import { run } from '../format/run';
import type { ComponentSourceContext } from '../model';

export interface Timing {
  readonly stallMs: number;
  readonly totalMs: number;
}

const defaultTiming: Timing = { stallMs: 30_000, totalMs: 15 * 60_000 };
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

export interface Download {
  readonly url: URL;
  /** The artifact name; with the status, the only request detail errors carry. */
  readonly file: string;
  readonly context: ComponentSourceContext;
  /** Sent to the origin of `url` only. */
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly redirects?: readonly string[] | undefined;
  readonly timing?: Timing | undefined;
}

interface Guard {
  readonly signal: AbortSignal;
  readonly stallMs: number;
  readonly file: string | undefined;
}

const failure = (reason: string, file?: string) =>
  componentError('input_failed', reason, file === undefined ? {} : { file });

function ignore() {}

function isLoopback(host: string) {
  return host === 'localhost' || host === '[::1]' || /^127(\.\d+){3}$/.test(host);
}

/** A URL a source may request: https, or http to loopback, without user info. */
function endpoint(value: string | URL, base?: URL): URL {
  if (!URL.canParse(value, base)) throw failure('The source URL is invalid');
  const url = new URL(value, base);
  if (url.username !== '' || url.password !== '')
    throw failure('Source URLs must not carry credentials; use headers');
  const plain = url.protocol === 'http:' && isLoopback(url.hostname);
  if (url.protocol !== 'https:' && !plain)
    throw failure('Sources use https; http only reaches loopback');
  return url;
}

/** `path` below `base`; dot segments must have been rejected by the caller. */
export function under(base: string | URL, path: string): URL {
  const url = endpoint(base);
  url.pathname = `${url.pathname.replace(/\/$/, '')}/${path}`;
  return url;
}

/** A relative path without dot segments, escapes, query or fragment. */
export function logicalPath(path: string): string {
  const segments = path.split('/');
  const dotted = segments.some((segment) => segment === '' || segment === '.' || segment === '..');
  // oxlint-disable-next-line no-control-regex -- control characters are what is rejected
  if (dotted || /[\\?#%\u0000-\u001f]/.test(path))
    throw failure('The artifact name is not a plain relative path');
  return path;
}

/** Only a system code such as ECONNREFUSED: a raw network error may quote headers or URLs. */
function codeOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  if ('code' in error && typeof error.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(error.code))
    return ` (${error.code})`;
  return 'cause' in error ? codeOf(error.cause) : '';
}

/** One network wait, bounded by the stall timeout and cut off by the guard's signal. */
function step<A>(guard: Guard, work: (signal: AbortSignal) => Promise<A>): Promise<A> {
  const program = Effect.tryPromise({
    try: (interrupted) => work(AbortSignal.any([guard.signal, interrupted])),
    catch: (cause) => failure(`The request failed${codeOf(cause)}`, guard.file),
  }).pipe(
    Effect.timeoutOrElse({
      duration: guard.stallMs,
      orElse: () => Effect.fail(failure('The server stopped responding', guard.file)),
    }),
  );
  return run(program, guard.signal);
}

function request(options: Download, guard: Guard, url: URL): Promise<Response> {
  return step(guard, (signal) => {
    const headers = new Headers(url.origin === options.url.origin ? options.headers : {});
    headers.set('accept-encoding', 'identity');
    return fetch(url, { headers, redirect: 'manual', signal });
  });
}

async function respond(options: Download, guard: Guard): Promise<Response> {
  const allowed = [options.url, ...(options.redirects ?? []).map((origin) => endpoint(origin))];
  const origins = new Set(allowed.map((url) => url.origin));
  let url = options.url;
  for (let redirects = 0; redirects <= 5; redirects++) {
    const response = await request(options, guard, url);
    if (response.status === 200) return response;
    void response.body?.cancel().catch(ignore);
    const location = response.headers.get('location');
    if (!redirectStatuses.has(response.status) || location === null)
      throw failure(`The server answered ${response.status}`, options.file);
    url = endpoint(location, url);
    if (!origins.has(url.origin)) throw failure('Redirect to an unauthorised origin', options.file);
  }
  throw failure('Too many redirects', options.file);
}

/** GETs `options.url`; the returned stream keeps the stall and overall bounds. */
export async function download(options: Download): Promise<ReadableStream<Uint8Array>> {
  const { stallMs, totalMs } = options.timing ?? defaultTiming;
  const signal = AbortSignal.any([options.context.signal, AbortSignal.timeout(totalMs)]);
  const guard: Guard = { signal, stallMs, file: options.file };
  const response = await respond(options, guard);
  const reader = (response.body ?? new Blob().stream()).getReader();
  const cancel = () => reader.cancel().catch(ignore);
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const part = await step(guard, () => reader.read()).catch((error: unknown) => {
          void cancel();
          throw error;
        });
        if (part.done) controller.close();
        else controller.enqueue(part.value);
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
}
