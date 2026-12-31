import { Cause, Deferred, Effect, Exit, Scope } from 'effect';
import { combineFailures } from '../../../errors';
import { cleanupDeadline } from '../../../resources';
import type { CloseOptions, Deadline } from '../../types';
import { closeLifetime, SessionError } from '../lifetime';
import { stopped } from './acquire';
import { answer, releaseNodes } from './nodes';
import type { Node } from './nodes';

export interface Binding {
  /** The bindings to open first. */
  readonly needs: readonly string[];
  /** Opens the binding into `node.lifetime`, which releases it. */
  readonly open: (node: Node) => Effect.Effect<void, unknown>;
}

interface GraphOptions {
  readonly concurrency: number;
  readonly timeoutMs: number | undefined;
  /** Whether a later request may open again what a failed one released cleanly. */
  readonly retries: boolean;
}

interface Graph extends GraphOptions {
  readonly nodes: Map<string, Node>;
  /** Set once the graph is cancelled or closing: nothing more opens. */
  stopped?: { readonly reason: unknown };
  /** What a release could not undo and no caller may be listening for. */
  readonly left: unknown[];
  readonly rollbacks: Set<Deferred.Deferred<void>>;
}

/** Fails with the reason if the opening of the binding was cancelled. */
const uncancelled = (node: Node) =>
  Effect.suspend(() =>
    Deferred.isDoneUnsafe(node.cancel)
      ? Effect.flatMap(Deferred.await(node.cancel), Effect.fail)
      : Effect.void,
  );

/** Records how the opening ended; a failure that something already gave the binding stays. */
function settle(node: Node, exit: Exit.Exit<void, unknown>) {
  return Effect.gen(function* () {
    if (Exit.isSuccess(exit)) return yield* Deferred.succeed(node.opened, undefined);
    const thrown = Cause.squash(exit.cause);
    const error = thrown instanceof SessionError ? thrown.cause : thrown;
    const cause = Deferred.isDoneUnsafe(node.cancel)
      ? stopped(yield* Deferred.await(node.cancel), error)
      : error;
    node.failure ??= { cause };
    return yield* Deferred.fail(node.opened, node.failure.cause);
  });
}

/** Releases what arrived after the release of the binding stopped waiting for it. */
const arrived = (node: Node) =>
  Effect.map(closeLifetime(node.lifetime), (errors) => answer([node], errors));

/** Opens a binding once what it needs is open. It never fails: the node holds the outcome. */
function openNode(node: Node, needs: readonly Node[], binding: Binding) {
  return Effect.forEach(needs, (need) => Deferred.await(need.opened), {
    concurrency: 'unbounded',
    discard: true,
  }).pipe(
    Effect.andThen(uncancelled(node)),
    Effect.andThen(Effect.suspend(() => binding.open(node))),
    // What arrives after the cancellation is released, never handed over.
    Effect.andThen(uncancelled(node)),
    Effect.exit,
    Effect.flatMap((exit) => settle(node, exit)),
    Effect.andThen(Effect.suspend(() => (node.abandoned ? arrived(node) : Effect.void))),
  );
}

/** The node of a binding, opening it unless someone already asked for it. */
function join(graph: Graph, name: string, binding: Binding, user: object) {
  return Effect.suspend(() => {
    const known = graph.nodes.get(name);
    if (known) {
      known.users.add(user);
      return Effect.succeed(known);
    }
    const node: Node = {
      needs: binding.needs,
      lifetime: {
        scope: Scope.makeUnsafe(),
        errors: [],
        deadline: cleanupDeadline(graph.timeoutMs),
      },
      cancel: Deferred.makeUnsafe(),
      opened: Deferred.makeUnsafe(),
      answer: Deferred.makeUnsafe(),
      users: new Set([user]),
      pinned: false,
      used: false,
      repeatable: true,
      abandoned: false,
    };
    if (graph.stopped) Deferred.doneUnsafe(node.cancel, Effect.succeed(graph.stopped.reason));
    // Reserved before anything is awaited, so whoever asks next joins this opening.
    graph.nodes.set(name, node);
    const needs = binding.needs.flatMap((need) => graph.nodes.get(need) ?? []);
    const opening = openNode(node, needs, binding);
    return Effect.as(Effect.forkDetach(opening, { startImmediately: true }), node);
  });
}

/** Takes what no request is using any more, and cancels what of it is still opening. */
function doom(graph: Graph, names: Iterable<string>, cause: unknown) {
  const doomed = new Map<string, Node>();
  for (const name of names) {
    const node = graph.nodes.get(name);
    if (!node || node.users.size || node.pinned || node.released) continue;
    doomed.set(name, node);
    node.failure ??= { cause };
    if (!Deferred.isDoneUnsafe(node.opened))
      Deferred.doneUnsafe(node.cancel, Effect.succeed(cause));
  }
  return doomed;
}

/** Only a release known to have left nothing behind allows a later request to open it again. */
function forget(graph: Graph, doomed: ReadonlyMap<string, Node>) {
  return Effect.forEach(
    doomed,
    ([name, node]) =>
      Effect.gen(function* () {
        const left = node.released ? yield* Deferred.await(node.released) : [];
        if (graph.retries && node.repeatable && !left.length) graph.nodes.delete(name);
      }),
    { discard: true },
  );
}

/** Releases what only failed requests needed. */
function rollBack(graph: Graph, names: Iterable<string>, cause: unknown) {
  return Effect.gen(function* () {
    const doomed = doom(graph, names, cause);
    if (!doomed.size) return;
    const done = Deferred.makeUnsafe<void>();
    graph.rollbacks.add(done);
    const errors = yield* releaseNodes(graph.nodes, new Set(doomed.keys()), {
      deadline: cleanupDeadline(graph.timeoutMs),
      concurrency: graph.concurrency,
    });
    if (graph.stopped) graph.left.push(...errors);
    yield* forget(graph, doomed);
    answer(doomed.values(), errors);
    graph.rollbacks.delete(done);
    yield* Deferred.succeed(done, undefined);
  });
}

/** Fails with what the failed bindings answer, each distinct failure once. */
function answers(nodes: readonly Node[]) {
  return Effect.forEach(nodes, (node) => Effect.flip(Deferred.await(node.answer)), {
    concurrency: 'unbounded',
  }).pipe(
    Effect.flatMap((errors) => {
      const [first, ...others] = new Set(errors);
      return Effect.fail(
        others.length ? combineFailures([first, ...others], 'Bindings failed to open') : first,
      );
    }),
  );
}

/** `plan` has every binding after what it needs. */
function request(graph: Graph, plan: ReadonlyMap<string, Binding>) {
  return Effect.gen(function* () {
    // A recorded failure is joined, also while it is still being released: nothing is started.
    const recorded = Array.from(plan.keys()).flatMap((name) => {
      const node = graph.nodes.get(name);
      return node?.failure ? [node] : [];
    });
    if (recorded.length) yield* answers(recorded);
    const user = {};
    const wanted: Node[] = [];
    for (const [name, binding] of plan) wanted.push(yield* join(graph, name, binding, user));
    const outcome = yield* Effect.exit(
      Effect.forEach(wanted, (node) => Deferred.await(node.opened), {
        concurrency: 'unbounded',
        discard: true,
      }),
    );
    for (const node of wanted) node.users.delete(user);
    if (Exit.isSuccess(outcome)) {
      for (const node of wanted) node.pinned = true;
    } else {
      // Read now: the rollback of another request may mark what they share while this one releases.
      const failed = wanted.filter((node) => node.failure);
      yield* rollBack(graph, plan.keys(), Cause.squash(outcome.cause));
      yield* answers(failed);
    }
  });
}

/** Cancels what is still opening, and whatever is asked for from now on; what is open stays. */
function stop(graph: Graph, reason: unknown) {
  graph.stopped ??= { reason };
  for (const node of graph.nodes.values())
    if (!Deferred.isDoneUnsafe(node.opened))
      Deferred.doneUnsafe(node.cancel, Effect.succeed(reason));
}

/** Releases everything and returns what could not be undone. */
function close(graph: Graph, how: CloseOptions, deadline: Deadline) {
  return Effect.gen(function* () {
    for (const node of graph.nodes.values()) node.lifetime.failed = how;
    const errors = yield* releaseNodes(graph.nodes, new Set(graph.nodes.keys()), {
      deadline,
      concurrency: graph.concurrency,
    });
    for (const rollback of graph.rollbacks)
      yield* deadline
        .run('A binding still being released', () => Effect.runPromise(Deferred.await(rollback)))
        .pipe(Effect.catch((error) => Effect.sync(() => void errors.push(error))));
    answer(graph.nodes.values(), []);
    return [...graph.left, ...errors];
  });
}

/**
 * Bindings opened as they are asked for, each one once. Requests overlap: independent bindings open
 * at the same time, and those that need one another share it, or its failure.
 */
/** Marks `names` as asked for, with everything they needed. */
function promote(graph: Graph, names: readonly string[]) {
  for (const name of names) {
    const node = graph.nodes.get(name);
    if (!node || node.used) continue;
    node.used = true;
    promote(graph, node.needs);
  }
}

export function demandGraph(options: GraphOptions) {
  const graph: Graph = { ...options, nodes: new Map(), left: [], rollbacks: new Set() };
  return {
    has: (name: string) => graph.nodes.get(name)?.pinned === true,
    request: (plan: ReadonlyMap<string, Binding>) => request(graph, plan),
    promote: (names: readonly string[]) => promote(graph, names),
    used: (name: string) => graph.nodes.get(name)?.used === true,
    stop: (reason: unknown) => stop(graph, reason),
    close: (how: CloseOptions, deadline: Deadline) => close(graph, how, deadline),
  };
}
