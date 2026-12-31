import { Effect, Scope } from 'effect';
import { combineFailures, TinfraError } from '../../../errors';
import { cleanupDeadline } from '../../../resources';
import type { CloseOptions, Deadline, ScopeKind, SessionOutputs } from '../../types';
import { acquire, scopedPlan, scopedResources } from '../hosting';
import { attempt, closeLifetime, own, run, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { closure, environment } from '../state';
import type { State } from '../state';
import {
  borrow,
  checkValueScopes,
  enterResources,
  newOutputs,
  withClients,
} from './scoped-resources';
import { build } from './values';
import { undoing } from './open';

const kinds: readonly ScopeKind[] = ['session', 'suite', 'test'];

function extend(state: State, current: Snapshot, names: readonly string[], lifetime: Lifetime) {
  return Effect.gen(function* () {
    const needed = closure(state, names);
    const plan = scopedPlan(environment(state), needed.resources);
    checkValueScopes(state, plan, needed.values);
    const pending = plan.shared.filter((name) => !Object.hasOwn(current.outputs, name));
    const available = borrow(plan.resources, current.outputs);
    const acquired = yield* own(
      lifetime,
      attempt(() =>
        acquire(available, pending, {
          capabilities: state.capabilities,
          cleanupTimeoutMs: state.cleanupTimeoutMs,
        }),
      ),
      (owned, deadline) => owned.release(lifetime.failed, deadline),
    );
    const fresh = newOutputs(acquired.outputs, current.outputs);
    const opened = yield* withClients(state, plan.resources, fresh, lifetime);
    const outputs = { ...current.outputs, ...fresh };
    const all = new Map([...current.all, ...opened]);
    const forked = new Set(current.forked);
    const testClients = new Set(current.testClients);
    const scoped = scopedResources(plan, needed.resources);
    for (const kind of kinds) {
      const forks = scoped.forks.filter((name) => !forked.has(name));
      yield* enterResources(
        {
          kind,
          state,
          all,
          outputs,
          resources: plan.resources,
          lifetime,
          testClients,
        },
        { forks, deferred: scoped.deferred, clients: needed.resources },
      );
      for (const name of forks) if (plan.resources[name]?.isolate === kind) forked.add(name);
      yield* buildMissing(state, kind, needed.values, { all, lifetime });
    }
    return { all, outputs, forked, testClients };
  });
}

function buildMissing(
  state: State,
  kind: ScopeKind,
  names: readonly string[],
  scope: { readonly all: Map<string, unknown>; readonly lifetime: Lifetime },
) {
  return Effect.gen(function* () {
    for (const name of names) {
      const entry = state.entries.get(name);
      if (entry?.kind === 'value' && entry.scope === kind && !scope.all.has(name))
        yield* build(name, entry, scope.all, scope.lifetime);
    }
  });
}

interface Snapshot {
  readonly all: Map<string, unknown>;
  readonly outputs: SessionOutputs;
  readonly forked: ReadonlySet<string>;
  readonly testClients: ReadonlySet<string>;
}

/** Each increment may use the ones before it, so they close newest first, against one deadline. */
async function closeAll(
  lifetimes: readonly Lifetime[],
  options: CloseOptions,
  deadline: Deadline,
  failures: unknown[],
) {
  for (const lifetime of lifetimes.toReversed()) {
    lifetime.failed = options;
    lifetime.deadline = deadline;
    failures.push(...(await run(closeLifetime(lifetime))));
  }
  if (failures.length) throw combineFailures(failures, 'Failed closing standalone test bindings');
}

const finished = () =>
  new TinfraError('scope_violation', 'Cannot use a binding after its test has finished');

/** The lifetimes of the increments of one test, in the order they were opened. */
interface Increments {
  readonly lifetimes: Lifetime[];
  /** Set once `close` takes them: an increment that arrives later releases itself. */
  taken: boolean;
}

function acquireMore(
  state: State,
  current: Snapshot,
  names: readonly string[],
  increments: Increments,
) {
  return run(
    Effect.gen(function* () {
      const lifetime: Lifetime = {
        scope: yield* Scope.make(),
        errors: [],
        deadline: cleanupDeadline(state.cleanupTimeoutMs),
      };
      const snapshot = yield* undoing(lifetime, extend(state, current, names, lifetime));
      // `close` stopped waiting for this acquisition: nobody else will release it.
      if (increments.taken) {
        const errors = yield* closeLifetime(lifetime);
        const cause = combineFailures([finished(), ...errors]);
        return yield* Effect.fail(new SessionError({ cause }));
      }
      increments.lifetimes.push(lifetime);
      return snapshot;
    }),
  );
}

/** Waits for the pending acquisition and closes every increment, against one deadline. */
async function closeIncrements(
  increments: Increments,
  pending: Promise<unknown>,
  options: CloseOptions,
  deadline: Deadline,
) {
  const failures: unknown[] = [];
  // An acquisition that ignores cancellation must not hang the close.
  await run(
    attempt(() => Effect.runPromise(deadline.run('A binding still being acquired', () => pending))),
  ).catch((error: unknown) => failures.push(error));
  increments.taken = true;
  await closeAll(increments.lifetimes, options, deadline, failures);
}

export function onDemand(state: State) {
  let current: Snapshot = {
    all: new Map(),
    outputs: {},
    forked: new Set(),
    testClients: new Set(),
  };
  const increments: Increments = { lifetimes: [], taken: false };
  const requested = new Set<string>();
  let pending = Promise.resolve();
  let closed = false;
  return {
    get(names: readonly string[]) {
      if (closed) throw finished();
      const result = pending.then(async () => {
        if (!names.every((name) => requested.has(name))) {
          current = await acquireMore(state, current, names, increments);
          for (const name of names) requested.add(name);
        }
        return names.map((name) => current.all.get(name));
      });
      pending = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
    close(options: CloseOptions) {
      closed = true;
      const deadline = cleanupDeadline(state.cleanupTimeoutMs);
      return closeIncrements(increments, pending, options, deadline);
    },
  };
}
