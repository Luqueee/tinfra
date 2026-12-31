import { Effect, Scope } from 'effect';
import { failuresAfter, TinfraError } from '../../../errors';
import { cleanupDeadline } from '../../../resources';
import { acquire, attach, scopedPlan } from '../hosting';
import type { ScopedPlan } from '../hosting';
import { attempt, own, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { closure, environment } from '../state';
import type { State } from '../state';
import type { StartOptions } from '../../types';
import { fill } from './values';
import { runOpening, undoing } from './open';
import type { Open } from './open';
import { checkValueScopes, withClients } from './scoped-resources';

function attachHost(plan: ScopedPlan, outputs: NonNullable<StartOptions['outputs']>) {
  const missing = [...plan.deferred.keys()].filter((name) => !Object.hasOwn(outputs, name));
  if (missing.length)
    throw new TinfraError(
      'missing_resource',
      `The host did not acquire: ${missing.join(', ')}; add them to its names`,
    );
  return attach(plan.resources, plan.shared, outputs);
}

/** Acquires what the session shares, or attaches to what the host acquired. */
function acquireShared(state: State, plan: ScopedPlan, options: StartOptions, errors: unknown[]) {
  const { outputs, signal, onProgress } = options;
  return attempt(async () =>
    outputs
      ? attachHost(plan, outputs)
      : acquire(plan.resources, plan.shared, {
          capabilities: state.capabilities,
          cleanupTimeoutMs: state.cleanupTimeoutMs,
          ...(signal ? { signal } : {}),
          ...(onProgress ? { onProgress } : {}),
        }),
  ).pipe(
    // An interrupt replaces this failure, which lists what was not released.
    Effect.tapError((failure) =>
      Effect.sync(() => {
        // It passed the reason on, which `runOpening` puts first.
        if (signal?.aborted) errors.push(...failuresAfter(failure.cause, signal.reason));
      }),
    ),
  );
}

/** The session scope: acquires the resources the names need and builds the session values. */
export async function openSession(
  state: State,
  names: readonly string[],
  options: StartOptions,
): Promise<Open> {
  const errors: unknown[] = [];
  const program = Effect.gen(function* () {
    const lifetime: Lifetime = {
      scope: yield* Scope.make(),
      errors,
      deadline: cleanupDeadline(state.cleanupTimeoutMs),
    };
    const opening = Effect.gen(function* () {
      const { needed, plan } = yield* Effect.try({
        try: () => {
          const selection = closure(state, names);
          const scoped = scopedPlan(environment(state), selection.resources);
          checkValueScopes(state, scoped, selection.values);
          return { needed: selection, plan: scoped };
        },
        catch: (cause) => new SessionError({ cause }),
      });
      const acquired = yield* own(
        lifetime,
        acquireShared(state, plan, options, errors),
        (value, deadline) => value.release(lifetime.failed, deadline),
      );
      const outputs = acquired.outputs;
      const all = yield* withClients(state, plan.resources, outputs, lifetime);
      return yield* fill(
        { kind: 'session', state, all, names, lifetime, plan, outputs },
        needed.values,
      );
    });
    return yield* undoing(lifetime, opening);
  });
  return runOpening(program, errors, options.signal);
}
