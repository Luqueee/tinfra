import { combineFailures, TinfraError } from '../../../errors';
import { Effect, Exit, Result, Scope } from 'effect';
import type {
  Bindings,
  Deadline,
  Names,
  SessionOutputs,
  SessionScope,
  SuiteScope,
} from '../../types';

export async function runUnknown<A>(program: Effect.Effect<A, unknown>): Promise<A> {
  const result = await Effect.runPromise(Effect.result(program));
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

/** The part of a `Tinfra` that connects it to a runner: the session and suite scopes of a file. */
export interface Attachable<B extends Bindings> {
  openFile(
    names: readonly Names<B>[],
    outputs: SessionOutputs,
  ): Promise<{ session: SessionScope<B, Names<B>>; suite: SuiteScope<B, Names<B>> }>;
}

export async function openScopes<B extends Bindings>(
  t: Attachable<B>,
  outputs: () => SessionOutputs | undefined,
  names: readonly Names<B>[],
) {
  const current = outputs();
  if (!current)
    throw new TinfraError(
      'missing_resource',
      'Run these tests with `tinfra test`: it acquires the project resources',
    );
  return t.openFile(names, current);
}

/** What `startScopes` opens; closing it closes the scopes nested inside. */
interface Started {
  readonly all: Map<string, unknown>;
  close(options?: undefined, deadline?: Deadline): Promise<void>;
}

/** How `start` opens: what stops it, and the cleanup its failures share. */
interface Opening {
  readonly signal?: AbortSignal | undefined;
  readonly deadline: Deadline;
}

/** The session, released with its scope; what it fails to release goes to `unreleased`. */
function ownedSession<T extends Started>(
  open: () => Promise<T>,
  deadline: Deadline,
  unreleased: unknown[],
) {
  return Effect.acquireRelease(Effect.tryPromise({ try: open, catch: (error) => error }), (owned) =>
    Effect.tryPromise({
      try: () => owned.close(undefined, deadline),
      catch: (error) => error,
    }).pipe(Effect.catch((error) => Effect.sync(() => void unreleased.push(error)))),
  );
}

export async function startScopes<T extends Started>(
  names: readonly string[],
  open: () => Promise<T>,
  nested: (session: T, names: readonly string[], options: Opening) => Effect.Effect<T, unknown>,
  options: Opening,
): Promise<AsyncDisposable> {
  const unreleased: unknown[] = [];
  const program = Effect.gen(function* () {
    const lifetime = yield* Scope.make();
    return yield* Effect.gen(function* () {
      const owned = ownedSession(open, options.deadline, unreleased);
      const session = yield* Scope.provide(owned, lifetime);
      const test = yield* nested(session, names, options);
      const values = names
        .filter((name) => test.all.has(name))
        .map((name): [string, unknown] => [name, test.all.get(name)]);
      let closed: Promise<void> | undefined;
      return Object.assign(Object.fromEntries(values), {
        [Symbol.asyncDispose]: () =>
          (closed ??= (async () => {
            await Effect.runPromise(Scope.close(lifetime, Exit.void));
            if (unreleased.length) throw unreleased[0];
          })()),
      });
    }).pipe(
      Effect.catch((failure) =>
        Effect.flatMap(Scope.close(lifetime, Exit.void), () =>
          Effect.fail(unreleased.length ? combineFailures([failure, ...unreleased]) : failure),
        ),
      ),
      Effect.onExit((exit) =>
        Exit.isFailure(exit) ? Scope.close(lifetime, Exit.void) : Effect.void,
      ),
    );
  });
  // Not interrupted: each scope watches the signal and reports what it could not release.
  return runUnknown(program);
}
