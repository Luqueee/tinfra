import { connect } from 'node:net';
import { Data, Effect, Schedule } from 'effect';
import { TinfraError } from '../../errors';

/** A readiness check; HTTP accepts any 2xx unless a status is specified. */
export type Ready =
  | { readonly type: 'tcp'; readonly timeoutMs?: number }
  | { readonly type: 'exec'; readonly command: readonly string[]; readonly timeoutMs?: number }
  | {
      readonly type: 'http';
      readonly path: string;
      readonly status?: number;
      readonly timeoutMs?: number;
    };

/** Refuses a declaration, before any engine is asked for anything. */
export function invalid(why: string): never {
  throw new TinfraError('invalid_options', why);
}

/** `path` on `base`; refuses one that would leave it, such as `//other` or a full URL. */
function localUrl(path: string, base = 'http://localhost'): URL {
  const local = typeof path === 'string' && path.startsWith('/') && !path.startsWith('//');
  const url = local ? new URL(path, base) : undefined;
  if (url?.origin !== new URL(base).origin) invalid('Readiness path must be a local absolute path');
  return url;
}

/** What a TCP or HTTP probe connects to. */
type Probed = Readonly<Record<string, { readonly protocol: string; readonly port: number }>>;

/**
 * The endpoint a TCP or HTTP probe connects to: the one `ready.endpoint` names, or the only port
 * that can answer. Never the first one declared.
 *
 * @throws If there is none, or there are several and none is named.
 */
export function probeEndpoint(
  { type, endpoint }: { readonly type: 'tcp' | 'http'; readonly endpoint?: string },
  endpoints: Probed = {},
): Probed[string] {
  const answers = ({ protocol }: Probed[string]) =>
    type === 'tcp' || protocol === 'http' || protocol === 'https';
  if (endpoint !== undefined) {
    const named = Object.hasOwn(endpoints, endpoint) ? endpoints[endpoint] : undefined;
    if (!named) invalid(`ready.endpoint "${endpoint}" is not a declared endpoint`);
    if (!answers(named)) invalid(`ready.endpoint "${endpoint}" does not speak HTTP`);
    return named;
  }
  const [only, ...others] = Object.values(endpoints).filter(answers);
  const what = type === 'http' ? 'HTTP' : 'TCP';
  if (!only)
    invalid(`The ${what} readiness probe needs an endpoint: declare one, or use an exec probe`);
  const differs = (other: Probed[string]) =>
    other.port !== only.port || (type === 'http' && other.protocol !== only.protocol);
  if (others.some(differs))
    invalid(`The ${what} readiness probe has several endpoints: name one in ready.endpoint`);
  return only;
}

/** Rejects a probe that could not run: an unknown type, no command, or no endpoint to connect to. */
export function checkReady(
  ready: Ready & { readonly endpoint?: string },
  endpoints: Probed | undefined,
): void {
  if (ready.type === 'exec') {
    const { command } = ready;
    if (
      !Array.isArray(command) ||
      !command[0] ||
      !command.every((part) => typeof part === 'string')
    )
      invalid('ready.command needs a program and its arguments, as text');
    return;
  }
  if (ready.type !== 'tcp' && ready.type !== 'http')
    invalid('ready.type is "exec", "tcp" or "http"');
  if (ready.type === 'http') localUrl(ready.path);
  probeEndpoint(ready, endpoints);
}

/** Checks a local HTTP endpoint once. */
export async function httpReady(
  base: string,
  probe: Extract<Ready, { type: 'http' }>,
  signal: AbortSignal,
): Promise<true | string> {
  const url = localUrl(probe.path, base);
  try {
    const response = await fetch(url, { signal, redirect: 'manual' });
    await response.body?.cancel();
    return (
      (probe.status === undefined ? response.ok : response.status === probe.status) ||
      `http ${probe.path} returned ${response.status}`
    );
  } catch (error) {
    if (signal.aborted) throw error;
    return `http ${probe.path} connection failed`;
  }
}

/** One attempt that reports success or a short, secret-free reason it is not ready yet. */
export type Attempt = (signal: AbortSignal) => Promise<true | string>;

export interface WaitOptions {
  readonly what: string;
  readonly displayTimeoutMs?: number;
  readonly probe?: string;
  readonly timeoutMs: number;
  readonly intervalMs?: number;
}

class NotReady extends Data.TaggedError('NotReady')<{ readonly reason: string }> {}

/** Retries `attempt` until it succeeds, the deadline passes or the signal aborts. */
export function waitUntil(attempt: Attempt, options: WaitOptions) {
  let last = options.probe ?? 'no attempt finished';
  return Effect.gen(function* () {
    const result = yield* Effect.tryPromise({ try: attempt, catch: (error) => error });
    if (result === true) return;
    last = result;
    yield* Effect.fail(new NotReady({ reason: result }));
  }).pipe(
    Effect.retry({
      schedule: Schedule.spaced(options.intervalMs ?? 250),
      while: (error) => error instanceof NotReady,
    }),
    Effect.timeoutOrElse({
      duration: options.timeoutMs,
      orElse: () =>
        Effect.fail(
          new Error(
            `${options.what} was not ready within ${options.displayTimeoutMs ?? options.timeoutMs} ms (last: ${last})`,
          ),
        ),
    }),
  );
}

/** Succeeds when a TCP connection to `host:port` opens within one second. */
export function tcpOpen(host: string, port: number, signal: AbortSignal): Promise<true | string> {
  return new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 1000, signal });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve('connection timed out');
    });
    socket.once('error', (error: NodeJS.ErrnoException) =>
      resolve(error.code ?? 'connection failed'),
    );
  });
}
