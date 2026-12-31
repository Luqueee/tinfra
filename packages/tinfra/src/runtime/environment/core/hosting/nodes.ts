import { Deferred, Effect, Result } from 'effect';
import { inDependencyOrder } from '../../../execution';
import type { Deadline } from '../../types';
import { closeLifetime } from '../lifetime';
import type { Lifetime } from '../lifetime';
import { withCleanup } from './acquire';

/** One binding of a graph that is opened on demand. */
export interface Node {
  readonly needs: readonly string[];
  /** What it owns; closing it releases the binding. */
  readonly lifetime: Lifetime;
  /** Completed with the reason that cancels its opening, and nobody else's. */
  readonly cancel: Deferred.Deferred<unknown>;
  /** The end of its opening. */
  readonly opened: Deferred.Deferred<void, unknown>;
  /** Fails, once a failed binding is released, with what to tell whoever asked for it. */
  readonly answer: Deferred.Deferred<never, unknown>;
  /** The requests in flight that need it. */
  readonly users: Set<object>;
  /** A request that needed it succeeded, so it stays until the graph closes. */
  pinned: boolean;
  /** It was asked for, itself or through a dependent: a preload alone does not. */
  used: boolean;
  /** Releasing it cleanly is enough to open it again. */
  repeatable: boolean;
  /** Its release stopped waiting for its opening, which then releases what arrived. */
  abandoned: boolean;
  failure?: { readonly cause: unknown };
  /** Present once its release has started; completed with what that could not undo. */
  released?: Deferred.Deferred<readonly unknown[]>;
}

/** Answers whoever asked for these released bindings; what could not be undone is told once. */
export function answer(nodes: Iterable<Node>, errors: readonly unknown[]) {
  const told = new Map<unknown, unknown>();
  for (const { failure, answer: waiting } of nodes) {
    if (!failure || Deferred.isDoneUnsafe(waiting)) continue;
    const { cause } = failure;
    if (!told.has(cause)) told.set(cause, told.size ? cause : withCleanup(cause, errors));
    Deferred.doneUnsafe(waiting, Effect.fail(told.get(cause)));
  }
}

function closeNode(node: Node, deadline: Deadline) {
  return Effect.gen(function* () {
    node.lifetime.deadline = deadline;
    if (Deferred.isDoneUnsafe(node.opened)) return yield* closeLifetime(node.lifetime);
    const waited = yield* Effect.result(
      deadline.run('A binding still being acquired', () =>
        Effect.runPromise(Effect.exit(Deferred.await(node.opened))),
      ),
    );
    if (Result.isSuccess(waited)) return yield* closeLifetime(node.lifetime);
    if (Deferred.isDoneUnsafe(node.opened))
      return [waited.failure, ...(yield* closeLifetime(node.lifetime))];
    // Still ours: the opening releases it as it ends.
    node.abandoned = true;
    return [waited.failure];
  });
}

/** Starts the release of one binding, or else waits for the one already under way. */
function releaseNode(node: Node, deadline: Deadline, errors: unknown[]) {
  const underway = node.released;
  if (underway) return Effect.asVoid(Deferred.await(underway));
  const released = Deferred.makeUnsafe<readonly unknown[]>();
  node.released = released;
  return closeNode(node, deadline).pipe(
    Effect.flatMap((failed) => {
      errors.push(...failed);
      return Deferred.succeed(released, failed);
    }),
    Effect.asVoid,
  );
}

/**
 * Releases the named bindings, dependents first, also those whose release is already under way, and
 * returns what failed in those whose release started here. `nodes` has every binding after what it
 * needs.
 */
export function releaseNodes(
  nodes: ReadonlyMap<string, Node>,
  names: ReadonlySet<string>,
  { deadline, concurrency }: { readonly deadline: Deadline; readonly concurrency: number },
) {
  return Effect.gen(function* () {
    const errors: unknown[] = [];
    const releases = new Map<string, Effect.Effect<void>>();
    const needs = new Map<string, readonly string[]>();
    const held = new Set(names);
    for (const [name, node] of nodes) {
      // A dependent that another rollback is releasing still holds back what it needs.
      if (node.released && node.needs.some((need) => held.has(need))) held.add(name);
      if (!held.has(name)) continue;
      needs.set(name, node.needs);
      releases.set(name, releaseNode(node, deadline, errors));
    }
    yield* inDependencyOrder(releases, needs, concurrency);
    return errors;
  });
}
