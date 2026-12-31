import { connect } from 'node:net';
import { Data, Effect, Schedule } from 'effect';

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

/** Checks a local HTTP endpoint once. */
export async function httpReady(
  base: string,
  probe: Extract<Ready, { type: 'http' }>,
  signal: AbortSignal,
): Promise<true | string> {
  if (!probe.path.startsWith('/') || probe.path.startsWith('//'))
    throw new Error('Readiness path must be a local absolute path');
  const url = new URL(probe.path, base);
  if (url.origin !== new URL(base).origin) throw new Error('Readiness path must be local');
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
