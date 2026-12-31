import { connect } from 'node:net';
import { TinfraError } from '../../../errors';
import { localUrl } from './condition';
import type { Ready } from './condition';

/** One attempt that reports success or a short, secret-free reason it is not ready yet. */
export type Attempt = (signal: AbortSignal) => Promise<true | string>;

/** Checks a local HTTP endpoint once. */
export async function httpReady(
  base: string,
  probe: Extract<Ready, { type: 'http' }>,
  signal: AbortSignal,
): Promise<true | string> {
  // Reasons show `url.pathname` only: the query may hold a secret.
  const url = localUrl(probe.path, base);
  try {
    const response = await fetch(url, { signal, redirect: 'manual' });
    await response.body?.cancel();
    return (
      (probe.status === undefined ? response.ok : response.status === probe.status) ||
      `http ${url.pathname} returned ${response.status}`
    );
  } catch (error) {
    if (signal.aborted) throw error;
    return `http ${url.pathname} connection failed`;
  }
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

/** The `probe` condition of a declaration: `false` is asked again, a throw ends the wait. */
export function probeAttempt(
  declared: Extract<Ready, { type: 'probe' }>,
  outputs: Readonly<Record<string, string>>,
): Attempt {
  return async (signal) => {
    let answer: unknown;
    try {
      answer = await declared.probe(outputs, { signal });
    } catch {
      if (signal.aborted) throw signal.reason;
      // What it threw is not shown: it may hold an output.
      throw new TinfraError('resource_failed', 'The readiness probe threw');
    }
    if (typeof answer !== 'boolean')
      throw new TinfraError('invalid_options', 'ready.probe must resolve true or false');
    return answer || 'probe returned false';
  };
}
