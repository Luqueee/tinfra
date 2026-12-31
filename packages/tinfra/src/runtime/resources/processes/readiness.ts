import { Effect } from 'effect';
import { httpReady, tcpOpen, waitUntil } from '../providers';
import type { OwnedChild } from './child';
import type { PortReady, StartedReady } from './model';

function baseUrl(marker: string): string {
  if (!/^http:\/\/127\.0\.0\.1:[0-9]+\/?$/.test(marker))
    throw new Error(`Invalid TINFRA_READY URL: ${marker}`);
  const url = new URL(marker);
  if (!url.port || Number(url.port) === 0) throw new Error(`Invalid TINFRA_READY port: ${marker}`);
  return url.origin;
}

function stoppedEarly(child: OwnedChild) {
  return Effect.promise(() => child.stopped).pipe(Effect.flatMap((error) => Effect.fail(error)));
}

function announced(child: OwnedChild, name: string, probe: PortReady, timeoutMs: number) {
  return Effect.promise(() => child.marker).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () =>
        Effect.fail(
          new Error(
            `"${name}" was not ready within ${timeoutMs} ms (${probe.type}: no ready marker)`,
          ),
        ),
    }),
    Effect.flatMap((marker) => Effect.try({ try: () => baseUrl(marker), catch: (error) => error })),
  );
}

/**
 * Waits until the probe succeeds on the process's loopback URL, which is `port` when the process
 * was given one and what it announced on its output otherwise. Fails if the process exits first.
 */
export function waitForReady(
  child: OwnedChild,
  probe: PortReady,
  details: { readonly name: string; readonly port?: number | undefined },
) {
  const { name, port } = details;
  const timeoutMs = probe.timeoutMs ?? 30_000;
  const deadline = Date.now() + timeoutMs;
  return Effect.gen(function* () {
    const base =
      port === undefined
        ? yield* announced(child, name, probe, timeoutMs)
        : `http://127.0.0.1:${port}`;
    yield* waitUntil(
      async (signal) => {
        if (probe.type === 'http') return httpReady(base, probe, signal);
        const url = new URL(base);
        const result = await tcpOpen(url.hostname, Number(url.port), signal);
        return result === true ? true : `tcp ${result}`;
      },
      {
        what: `"${name}"`,
        timeoutMs: Math.max(0, deadline - Date.now()),
        displayTimeoutMs: timeoutMs,
        probe: probe.type,
        intervalMs: 50,
      },
    );
    return base;
  }).pipe(Effect.raceFirst(stoppedEarly(child)));
}

/** Ready once the process has stayed alive for the settling time; fails if it exits before. */
export function waitStarted(child: OwnedChild, probe: StartedReady) {
  return Effect.sleep(probe.settleMs ?? 1000).pipe(Effect.raceFirst(stoppedEarly(child)));
}
