import { Effect } from 'effect';
import { TinfraError } from '../../../errors';
import { childrenOf, isGroup } from './condition';
import type { LeafShape, ReadyTree } from './condition';
import type { Attempt } from './probes';

/** How one condition is observed on one start of a resource. */
export interface Observation {
  readonly attempt: Attempt;
  /** Something that happened, such as a log line: once seen it is not asked again. */
  readonly event?: true;
}

export interface ReadinessOptions {
  readonly what: string;
  readonly intervalMs?: number;
  /** The deadline when the declaration gives none; default 30 000. */
  readonly timeoutMs?: number;
  /** What else has to hold before and after the wait; it shares the deadline of the whole. */
  readonly around?: (wait: Effect.Effect<void, unknown>) => Effect.Effect<void, unknown>;
}

/** Whether a condition holds. */
type Check = Effect.Effect<boolean, unknown>;

/** A compiled condition. */
interface Condition {
  /** Completes once the condition is met. */
  readonly wait: Effect.Effect<void, unknown>;
  /** Whether it holds now, without waiting for it. */
  readonly holds: Check;
}

interface Evaluation {
  readonly what: string;
  readonly intervalMs: number;
  startedAt: number;
  last: string;
}

function single({ attempt, event }: Observation, run: Evaluation): Condition {
  let seen = false;
  const holds: Check = Effect.suspend(() => {
    if (seen) return Effect.succeed(true);
    return Effect.tryPromise({ try: attempt, catch: (error) => error }).pipe(
      Effect.map((result) => {
        if (result === true) seen = event === true;
        else run.last = result;
        return result === true;
      }),
    );
  });
  const wait = Effect.gen(function* () {
    while (!(yield* holds)) yield* Effect.sleep(run.intervalMs);
  });
  return { wait, holds };
}

/** Waits for every condition, then asks all of them again at once, so that they hold together. */
function every(children: readonly Condition[], run: Evaluation): Condition {
  const unbounded = { concurrency: 'unbounded' } as const;
  const holds = Effect.all(
    children.map((child) => child.holds),
    unbounded,
  ).pipe(Effect.map((held) => held.every(Boolean)));
  const wait = Effect.gen(function* () {
    for (;;) {
      yield* Effect.all(
        children.map((child) => child.wait),
        unbounded,
      );
      if (yield* holds) return;
      yield* Effect.sleep(run.intervalMs);
    }
  });
  return { wait, holds };
}

/**
 * True as soon as one alternative holds, false once each has said it does not. They are asked side
 * by side, and again while one of them has not answered, so that it cannot hide the others.
 */
function anyHolds(children: readonly Condition[], run: Evaluation): Check {
  return Effect.suspend(() => {
    const unanswered = new Set(children);
    const asks = children.map((child) =>
      Effect.gen(function* () {
        for (;;) {
          // One that fails does not hold; the others still may.
          if (yield* Effect.orElseSucceed(child.holds, () => false)) return true;
          unanswered.delete(child);
          if (unanswered.size === 0) return false;
          yield* Effect.sleep(run.intervalMs);
        }
      }),
    );
    return Effect.raceAll(asks);
  });
}

/** Met by the first condition that is; any of them keeps it true afterwards. */
function some(children: readonly Condition[], run: Evaluation): Condition {
  const wait = Effect.raceAll(children.map((child) => child.wait));
  return { wait, holds: anyHolds(children, run) };
}

const late = (run: Evaluation, timeoutMs: number) =>
  Effect.suspend(() => {
    const message = `${run.what} was not ready within ${timeoutMs} ms (last: ${run.last})`;
    return Effect.fail(new TinfraError('timeout', message));
  });

/**
 * `timeoutMs` bounds meeting the condition, counted from the start of the wait, also meeting it
 * again after it stopped holding. Asking whether a met one still holds is bounded by what encloses
 * it, and one that did not meet its deadline never holds.
 */
function within(condition: Condition, timeoutMs: number | undefined, run: Evaluation): Condition {
  if (timeoutMs === undefined) return condition;
  const left = () => run.startedAt + timeoutMs - performance.now();
  let met = false;
  let failed = false;
  const holds: Check = Effect.suspend(() => (failed ? Effect.succeed(false) : condition.holds));
  const meet = Effect.suspend(() =>
    condition.wait.pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          met = true;
        }),
      ),
      Effect.timeoutOrElse({
        duration: Math.max(0, left()),
        orElse: () => {
          failed = !met;
          return late(run, timeoutMs);
        },
      }),
    ),
  );
  const wait = Effect.suspend(() => {
    if (!met || left() > 0) return meet;
    // Too late to wait again: it has to hold as it is.
    return Effect.flatMap(holds, (yes) => (yes ? Effect.void : late(run, timeoutMs)));
  });
  return { wait, holds };
}

function compile<Leaf extends LeafShape>(
  node: ReadyTree<Leaf>,
  observe: (leaf: Leaf) => Observation,
  run: Evaluation,
): Condition {
  if (!isGroup(node)) return within(single(observe(node), run), node.timeoutMs, run);
  const children = childrenOf(node).map((child) => compile(child, observe, run));
  return within(node.all ? every(children, run) : some(children, run), node.timeoutMs, run);
}

/**
 * Waits for a declaration that passed `checkTree`. `observe` is called once per condition, before
 * anything is awaited, and throws for what this start cannot observe. Every condition is waited for
 * from the same moment; the earliest deadline that applies to one wins.
 *
 * @returns An effect that fails with `timeout` at the deadline, or with what an attempt threw.
 */
export function awaitReady<Leaf extends LeafShape>(
  ready: ReadyTree<Leaf>,
  observe: (leaf: Leaf) => Observation,
  options: ReadinessOptions,
): Effect.Effect<void, unknown> {
  const { what, intervalMs = 250, timeoutMs = 30_000, around } = options;
  const last = isGroup(ready) ? 'no attempt finished' : ready.type;
  const run: Evaluation = { what, intervalMs, startedAt: 0, last };
  const deadline = ready.timeoutMs ?? timeoutMs;
  const { wait } = compile(ready, observe, run);
  const whole = around ? around(wait) : wait;
  return Effect.suspend(() => {
    run.startedAt = performance.now();
    return Effect.timeoutOrElse(whole, {
      duration: deadline,
      orElse: () => late(run, deadline),
    });
  });
}
