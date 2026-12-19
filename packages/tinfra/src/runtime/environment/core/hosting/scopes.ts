import { TinfraError } from '../../../resources';
import { Effect, Exit, Result, Scope } from 'effect';
import type { Bindings, Names, SessionOutputs, SessionScope } from '../../types';

export async function runUnknown<A>(
  program: Effect.Effect<A, unknown>,
  signal?: AbortSignal,
): Promise<A> {
  const result = await Effect.runPromise(Effect.result(program), signal ? { signal } : undefined);
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

export interface Attachable<B extends Bindings> {
  session(
    names: readonly Names<B>[],
    options: { readonly outputs: SessionOutputs },
  ): Promise<SessionScope<B, Names<B>>>;
}

export async function openScopes<B extends Bindings>(
  t: Attachable<B>,
  outputs: () => SessionOutputs | undefined,
  names: readonly Names<B>[],
) {
  const sessionResult = await Effect.runPromise(
    Effect.result(
      Effect.tryPromise({
        try: () => {
          const current = outputs();
          if (!current)
            throw new TinfraError(
              'missing_resource',
              'Run these tests with `tinfra test`: it acquires the project resources',
            );
          return t.session(names, { outputs: current });
        },
        catch: (error) => error,
      }),
    ),
  );
  if (Result.isFailure(sessionResult)) throw sessionResult.failure;
  const session = sessionResult.success;
  const result = await Effect.runPromise(
    Effect.result(
      Effect.tryPromise({
        try: () => session.suite(names),
        catch: (error) => error,
      }).pipe(
        Effect.onError(() =>
          Effect.asVoid(
            Effect.result(
              Effect.tryPromise({ try: () => session.close(), catch: (error) => error }),
            ),
          ),
        ),
      ),
    ),
  );
  if (Result.isFailure(result)) throw result.failure;
  return { session, suite: result.success };
}

export async function startScopes<
  T extends { readonly all: Map<string, unknown>; close(): Promise<void> },
>(
  names: readonly string[],
  open: () => Promise<T>,
  nested: (session: T, names: readonly string[]) => Effect.Effect<T, unknown>,
  signal?: AbortSignal,
): Promise<AsyncDisposable> {
  let releaseError: unknown;
  let releaseFailed = false;
  const program = Effect.gen(function* () {
    const lifetime = yield* Scope.make();
    return yield* Effect.gen(function* () {
      const session = yield* Scope.provide(
        Effect.acquireRelease(Effect.tryPromise({ try: open, catch: (error) => error }), (owned) =>
          Effect.tryPromise({ try: () => owned.close(), catch: (error) => error }).pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                releaseFailed = true;
                releaseError = error;
              }),
            ),
          ),
        ),
        lifetime,
      );
      const test = yield* nested(session, names);
      const values = names
        .filter((name) => test.all.has(name))
        .map((name): [string, unknown] => [name, test.all.get(name)]);
      let closed: Promise<void> | undefined;
      return Object.assign(Object.fromEntries(values), {
        [Symbol.asyncDispose]: () =>
          (closed ??= (async () => {
            await Effect.runPromise(Scope.close(lifetime, Exit.void));
            if (releaseFailed) throw releaseError;
          })()),
      });
    }).pipe(
      Effect.onExit((exit) =>
        Exit.isFailure(exit) ? Scope.close(lifetime, Exit.void) : Effect.void,
      ),
    );
  });
  return runUnknown(program, signal);
}
