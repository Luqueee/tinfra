import { Effect, Result } from 'effect';
import { ComponentError, componentError } from '../errors';
import type { ComponentErrorCode, ComponentErrorDetails } from '../errors';

export interface Failure extends ComponentErrorDetails {
  readonly code: ComponentErrorCode;
  readonly reason: string;
}

export const fail = (code: ComponentErrorCode, reason: string, details?: ComponentErrorDetails) =>
  Effect.fail(componentError(code, reason, details));

/** Runs a Promise step; anything that is not already a ComponentError becomes `failure`. */
export function attempt<A>(failure: Failure, work: () => A | Promise<A>) {
  return Effect.tryPromise({
    try: async () => work(),
    catch: (cause) =>
      cause instanceof ComponentError
        ? cause
        : componentError(failure.code, failure.reason, { ...failure, cause }),
  });
}

/**
 * The Promise edge. Abort is observed by the steps themselves, so finalizers never run while a
 * write is still in flight; an aborted operation rejects with `signal.reason`.
 */
export async function run<A>(
  program: Effect.Effect<A, ComponentError>,
  signal: AbortSignal,
): Promise<A> {
  signal.throwIfAborted();
  const result = await Effect.runPromise(Effect.result(program));
  if (Result.isSuccess(result)) return result.success;
  signal.throwIfAborted();
  throw result.failure;
}
