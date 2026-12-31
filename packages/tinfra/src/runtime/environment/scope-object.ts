import { Effect } from 'effect';
import { TinfraError } from '../errors';
import { cleanupDeadline } from '../resources';
import { closeFailed, openChild, openSession } from './core';
import type { Attachable, Open, State } from './core';
import type {
  Bindings,
  CloseOptions,
  Deadline,
  Names,
  SessionOutputs,
  SessionScope,
  SuiteScope,
} from './types';

/** The suite and test scopes of `start`; a failure here and the session share one `deadline`. */
export function nested(
  session: Open,
  names: readonly string[],
  options: { readonly signal?: AbortSignal | undefined; readonly deadline: Deadline },
) {
  return Effect.gen(function* () {
    const suite = yield* Effect.tryPromise({
      try: () => openChild(session, 'suite', names, options),
      catch: (error) => error,
    });
    return yield* Effect.tryPromise({
      try: () => openChild(suite, 'test', names, options),
      catch: (error) => error,
    });
  });
}

function openTestFile<B extends Bindings>(
  state: State,
  names: readonly Names<B>[],
  outputs: SessionOutputs,
): Promise<{ session: SessionScope<B, Names<B>>; suite: SuiteScope<B, Names<B>> }>;
/** The session and suite scopes of a test file. Undoing a failure to open them has one deadline. */
async function openTestFile(state: State, names: readonly string[], outputs: SessionOutputs) {
  const session = await openSession(state, names, { outputs });
  const deadline = cleanupDeadline(state.cleanupTimeoutMs);
  const suite = await openChild(session, 'suite', names, { deadline }).catch((error: unknown) =>
    closeFailed(error, () => session.close(undefined, deadline)),
  );
  return { session: plain(session), suite: plain(suite) };
}

/** What a runner opens its test files with; `state` is read when a file opens. */
export function testFiles<B extends Bindings>(state: () => State): Attachable<B> {
  return { openFile: (names, outputs) => openTestFile<B>(state(), names, outputs) };
}

/** The untyped scope object; `Root` gives it its public type through overloads. */
export function plain(open: Open): object {
  const values: Record<string, unknown> = {};
  for (const name of open.names) {
    if (open.all.has(name)) values[name] = open.all.get(name);
    else {
      const deferred = open.plan.deferred.get(name);
      if (deferred)
        Object.defineProperty(values, name, {
          enumerable: true,
          get() {
            throw new TinfraError(
              'scope_violation',
              `Resource "${name}" is not available in a ${open.kind} scope; it starts per ${deferred}`,
            );
          },
        });
    }
  }
  return {
    kind: open.kind,
    values: Object.freeze(values),
    ...(open.kind === 'session'
      ? { suite: async (names: readonly string[]) => plain(await openChild(open, 'suite', names)) }
      : {}),
    ...(open.kind === 'test'
      ? {}
      : { test: async (names: readonly string[]) => plain(await openChild(open, 'test', names)) }),
    close: (options?: CloseOptions) => open.close(options),
    [Symbol.asyncDispose]: () => open.close(),
  };
}
