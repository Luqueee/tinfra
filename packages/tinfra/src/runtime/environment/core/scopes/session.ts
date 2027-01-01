import { Effect, Scope } from 'effect';
import { cleanupDeadline } from '../../../resources';
import { scopedPlan } from '../hosting';
import { attempt, own, ownViews, run } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { clientsFor, closure, environment } from '../state';
import type { State } from '../state';
import type { StartOptions } from '../../types';
import { onDemand } from './on-demand';
import { assemble, released, runOpening, undoing } from './open';
import type { Child, Open } from './open';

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

/** By binding: what is shared, and the view of it that the scope objects show. */
export type Presented = ReadonlyMap<string, { readonly shared: unknown; readonly view: unknown }>;

const hasClient = (record: unknown) =>
  typeof record === 'object' && record !== null && ('client' in record || 'clients' in record);

/** The bindings of `names` whose view the enclosing scope does not already have. */
function unviewed(open: Open, inherited: Presented | undefined) {
  return open.names.flatMap((name) => {
    const entry = open.state.entries.get(name);
    const resource = open.plan.resources[name];
    const clients =
      entry?.kind === 'resource' && resource ? clientsFor(resource, entry.clients) : undefined;
    const shared = open.all.get(name);
    const made = inherited?.get(name)?.shared === shared;
    // Outputs alone are those of a binding whose clients each test makes.
    if (made || !hasClient(shared) || !clients?.some((client) => client.scoped)) return [];
    return [{ name, clients, shared }];
  });
}

/** Makes `open` own what releases its views: a child, so closed before what it has itself. */
function holder(open: Open, lifetime: Lifetime) {
  let closed: Promise<void> | undefined;
  const child: Child = {
    get closing() {
      return closed !== undefined;
    },
    close(_options, deadline) {
      if (closed) return closed;
      if (deadline) lifetime.deadline = deadline;
      closed = run(released(lifetime)).finally(() => open.children.delete(child));
      return closed;
    },
  };
  open.children.add(child);
}

/**
 * The views a direct session, and the suite scopes opened from it, show on their `values`: one per
 * client for as long as the scope that first shows it.
 */
export async function present(open: Open, inherited?: Presented): Promise<Presented | undefined> {
  const wanted = unviewed(open, inherited);
  if (!wanted.length) return inherited;
  const views = new Map(inherited);
  const lifetime: Lifetime = {
    scope: Scope.makeUnsafe('parallel'),
    errors: [],
    deadline: cleanupDeadline(open.state.cleanupTimeoutMs),
  };
  holder(open, lifetime);
  const making = Effect.forEach(
    wanted,
    ({ name, clients, shared }) => {
      const request = { name, clients, record: shared, scope: lifetime.scope };
      return ownViews(lifetime, request).pipe(
        Effect.tap((view) => Effect.sync(() => views.set(name, { shared, view }))),
      );
    },
    { discard: true },
  );
  await runOpening(undoing(lifetime, making), lifetime.errors, undefined);
  return views;
}
