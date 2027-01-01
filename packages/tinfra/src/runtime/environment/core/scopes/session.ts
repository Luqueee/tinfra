import { Effect, Scope } from 'effect';
import { cleanupDeadline } from '../../../resources';
import { scopedPlan } from '../hosting';
import { attempt, own } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { closure, environment } from '../state';
import type { State } from '../state';
import type { StartOptions } from '../../types';
import { onDemand } from './on-demand';
import { assemble, runOpening, undoing } from './open';
import type { Open } from './open';

type Owner = ReturnType<typeof onDemand>;

/**
 * Cancels what is being opened when `signal` aborts, and ends the session then or when what is up
 * dies; returns how to stop watching.
 */
function watch(owner: Owner, signal: AbortSignal | undefined, end: () => void) {
  const abort = () => {
    owner.cancel(signal?.reason);
    end();
  };
  signal?.addEventListener('abort', abort, { once: true });
  const unwatch = owner.onDeath(end);
  return () => {
    signal?.removeEventListener('abort', abort);
    unwatch();
  };
}

/**
 * The session scope: opens what the names need, asking the host of a managed run for what is shared, and keeps the
 * owner its children ask for more through.
 */
export async function openSession(
  state: State,
  names: readonly string[],
  { signal, onProgress, connection }: StartOptions,
): Promise<Open> {
  signal?.throwIfAborted();
  const errors: unknown[] = [];
  const owner = onDemand(state, { shares: true, retries: false, connection, onProgress });
  let opened: Open | undefined;
  // Whoever closes the session next gets what this one failed with.
  const end = () => void opened?.close({ failed: true }).catch(() => {});
  // Watched before the opening is, so that the reason is what cancels it.
  const unwatch = watch(owner, signal, end);
  const program = Effect.gen(function* () {
    const lifetime: Lifetime = {
      scope: yield* Scope.make(),
      errors,
      deadline: cleanupDeadline(state.cleanupTimeoutMs),
    };
    const opening = Effect.gen(function* () {
      yield* own(lifetime, Effect.succeed(owner), (held, deadline) =>
        held.close(lifetime.failed ?? {}, undefined, deadline),
      );
      yield* own(lifetime, Effect.succeed(unwatch), (stop) => stop());
      yield* attempt(() => owner.get(names));
      const plan = scopedPlan(environment(state), closure(state, names).resources);
      const { all, outputs: seen } = owner;
      const parts = { state, all, names, lifetime, plan, outputs: seen, owner };
      opened = assemble({ kind: 'session', ...parts });
      return opened;
    });
    return yield* undoing(lifetime, opening);
  });
  return runOpening(program, errors, signal);
}
