import { Effect, Exit, Scope } from 'effect';
import type { CloseOptions, Deadline } from '../../types';
import type { SessionError } from './effect';

export interface Lifetime {
  readonly scope: Scope.Closeable;
  readonly errors: unknown[];
  /** What releasing this scope counts against; a parent that closes it replaces it with its own. */
  deadline: Deadline;
  /** Set when the scope closes as failed. */
  failed?: CloseOptions;
}

interface Owned {
  /** Names the release for the deadline; omit it when the release enforces the deadline itself. */
  readonly what?: string;
  readonly interruptible?: boolean;
  /** A child of the lifetime scope, for releases that are independent of each other. */
  readonly scope?: Scope.Scope;
}

export function own<A>(
  lifetime: Lifetime,
  acquireValue: Effect.Effect<A, SessionError>,
  release: (value: A, deadline: Deadline) => unknown,
  { what, interruptible = false, scope = lifetime.scope }: Owned = {},
) {
  return Scope.provide(
    Effect.acquireRelease(
      acquireValue,
      (value) =>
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
      { interruptible },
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
