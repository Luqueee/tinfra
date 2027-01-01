import { Effect, Exit, Scope } from 'effect';
import type { CloseOptions, Deadline } from '../../types';
import { attempt } from './effect';
import type { SessionError } from './effect';

export interface Lifetime {
  readonly scope: Scope.Closeable;
  readonly errors: unknown[];
  /** What releasing this scope counts against; a parent that closes it replaces it with its own. */
  deadline: Deadline;
  /** Set when the scope closes as failed. */
  failed?: CloseOptions;
  /** Aborts when the opening of what it owns is cancelled; absent where nothing can cancel it. */
  cancelled?: AbortSignal;
  /** Aborts when the runner ends the test early, which the views of clients have to hear of. */
  readonly ends?: AbortSignal;
  /** Aborts, with the death as reason, when a resource the scope started itself dies. */
  readonly lost?: AbortController;
}

/**
 * `attempt` for application code that opens what the lifetime will own: its signal also aborts when
 * that opening is cancelled, and nothing starts once it has been. Interrupting the wait instead would
 * lose what arrives late.
 */
export function attemptOwned<A>(
  lifetime: Lifetime,
  operation: (signal: AbortSignal) => Promise<A>,
) {
  return attempt((signal) => {
    const { cancelled } = lifetime;
    const either = cancelled ? AbortSignal.any([signal, cancelled]) : signal;
    either.throwIfAborted();
    return operation(either);
  });
}

interface Owned {
  /** Names the release for the deadline; omit it when the release enforces the deadline itself. */
  readonly what?: string;
  /** A child of the lifetime scope, for releases that are independent of each other. */
  readonly scope?: Scope.Scope;
}

export function own<A>(
  lifetime: Lifetime,
  acquireValue: Effect.Effect<A, SessionError>,
  release: (value: A, deadline: Deadline) => unknown,
  { what, scope = lifetime.scope }: Owned = {},
) {
  return Scope.provide(
    Effect.acquireRelease(acquireValue, (value) =>
      Effect.suspend(() => {
        const { deadline } = lifetime;
        const work = () => release(value, deadline);
        return what === undefined
          ? Effect.tryPromise({ try: async () => work(), catch: (error) => error })
          : deadline.run(what, work);
      }).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            lifetime.errors.push(error);
          }),
        ),
      ),
    ),
    scope,
  );
}

/** Releases all the lifetime owns and returns what failed to, in the order it failed. */
export function closeLifetime(lifetime: Lifetime) {
  return Effect.map(
    Scope.close(lifetime.scope, Exit.void),
    (): readonly unknown[] => lifetime.errors,
  );
}
