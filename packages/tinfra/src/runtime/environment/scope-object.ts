import { TinfraError } from '../errors';
import { Effect } from 'effect';
import { openChild } from './core';
import type { Open } from './core';
import type { CloseOptions } from './types';

export function nested(session: Open, names: readonly string[]) {
  return Effect.gen(function* () {
    const suite = yield* Effect.tryPromise({
      try: (signal) => openChild(session, 'suite', names, signal),
      catch: (error) => error,
    });
    return yield* Effect.tryPromise({
      try: (signal) => openChild(suite, 'test', names, signal),
      catch: (error) => error,
    });
  });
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
