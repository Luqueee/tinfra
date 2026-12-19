import { Effect, Result } from 'effect';
import { endpointOrigin } from '../port';
import type { WorkspaceInstance } from '../port';

export const defaultTimeoutMs = 30_000;
const probeTimeoutMs = 3_000;
const intervalMs = 500;

/** Waits for a 2xx answer at `path`, without following redirects, and returns the origin. */
function answered(instance: WorkspaceInstance, path: string, timeoutMs: number) {
  const failed = instance.failed;
  const failure: Effect.Effect<never, unknown> =
    failed === undefined
      ? Effect.never
      : Effect.tryPromise({ try: () => failed, catch: (error) => error });
  const probe = Effect.gen(function* () {
    const endpoint = yield* Effect.tryPromise({
      try: (signal) => instance.ready({ signal }),
      catch: (error) => error,
    });
    const url = yield* Effect.try({ try: () => endpointOrigin(endpoint), catch: (error) => error });
    while (true) {
      const available = yield* Effect.tryPromise({
        try: async (signal) => {
          const response = await fetch(`${url}${path}`, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(probeTimeoutMs)]),
            redirect: 'manual',
          });
          await response.body?.cancel();
          return response.status >= 200 && response.status < 300;
        },
        catch: (error) => error,
      }).pipe(Effect.catch(() => Effect.succeed(false)));
      if (available) return url;
      yield* Effect.sleep(intervalMs);
    }
  });
  return Effect.raceFirst(probe, failure).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () => Effect.fail(new DOMException('Workspace readiness timed out', 'TimeoutError')),
    }),
  );
}

/** Resolves with the workspace origin, or rejects with the failure or the abort reason. */
export async function waitForOrigin(
  instance: WorkspaceInstance,
  path: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<string> {
  const outcome = await Effect.runPromise(Effect.result(answered(instance, path, timeoutMs)), {
    signal,
  }).catch((error: unknown) => {
    if (signal.aborted) throw signal.reason;
    throw error;
  });
  if (Result.isFailure(outcome)) throw outcome.failure;
  return outcome.success;
}
