import { Effect, Exit, Scope } from 'effect';
import { TinfraError } from '../../../errors';
import { acquire, attach, scopedPlan } from '../hosting';
import type { ScopedPlan } from '../hosting';
import { attempt, closeLifetime, own, run, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { closure, environment } from '../state';
import type { State } from '../state';
import type { StartOptions } from '../../types';
import { fill } from './values';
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

/** The session scope: acquires the resources the names need and builds the session values. */
export async function openSession(
  state: State,
  names: readonly string[],
  options: StartOptions,
): Promise<Open> {
  const program = Effect.gen(function* () {
    const lifetime: Lifetime = { scope: yield* Scope.make(), errors: [] };
    return yield* Effect.gen(function* () {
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
        attempt(async () =>
          options.outputs
            ? attachHost(plan, options.outputs)
            : acquire(plan.resources, plan.shared, {
                capabilities: state.capabilities,
                ...(options.signal ? { signal: options.signal } : {}),
                ...(options.onProgress ? { onProgress: options.onProgress } : {}),
              }),
        ),
        (value) => value.release(lifetime.failed),
      );
      const outputs = acquired.outputs;
      const all = yield* withClients(state, plan.resources, outputs, lifetime);
      return yield* fill(
        { kind: 'session', state, all, names, lifetime, plan, outputs },
        needed.values,
      );
    }).pipe(
      Effect.onExit((exit) =>
        Exit.isFailure(exit) ? Effect.asVoid(Effect.result(closeLifetime(lifetime))) : Effect.void,
      ),
    );
  });
  return run(program, options.signal);
}
