import { Effect } from 'effect';
import { differences, observedOf, orderName, unstableMessage } from '../checks';
import type { Serial } from '../checks';
import { crashedAloneMessage } from './message';
import type { Operations, Reply, Script } from './model';
import { call, crashed, observe, start, unjudged } from './perform';

/** The two runs of an order start this far apart, so that a date in seconds differs too. */
const APART_MS = 1050;
const MIN_JITTER_MS = 4;

interface Run extends Serial {
  readonly id: string;
  readonly replies: readonly Reply[];
  readonly durations: readonly number[];
}

export interface Learned {
  /** What each order leaves. */
  readonly serial: readonly [Serial, Serial];
  /** The longest delay before an operation that is sent at once. */
  readonly jitter: number;
}

const oneAfterTheOther = (script: Script, operations: Operations) =>
  Effect.gen(function* () {
    const order = operations.map(([name]) => name);
    const round = yield* start(script, 'while learning');
    const replies: Reply[] = [];
    const durations: number[] = [];
    for (const operation of operations) {
      const from = performance.now();
      replies.push(yield* call(operation, round));
      durations.push(performance.now() - from);
    }
    const seen = yield* observe(script, round);
    if (seen.error) {
      const message = `\`read\` threw while learning ${orderName(order)}: ${seen.error.said}`;
      return yield* Effect.fail(unjudged(message, seen.error.cause));
    }
    // Two of them are always equal for `isDeepStrictEqual`, so every attempt would pass.
    if (seen.value instanceof Response) {
      return yield* Effect.fail(
        unjudged('`read` returned a `Response`, which cannot be compared: return its body.'),
      );
    }
    const outcome = observedOf(replies, seen.value);
    const run: Run = { order, outcome, id: round.id, replies, durations };
    return run;
  });

/** Why two runs of the same order cannot be trusted. */
function unstable({ order, outcome, id }: Run, again: Run) {
  const changed = order.find(
    (name) => outcome.accepted.includes(name) !== again.outcome.accepted.includes(name),
  );
  if (changed !== undefined) {
    return unjudged(
      `Two runs of ${orderName(order)} differ: \`${changed}\` was accepted in one and refused in the other.`,
    );
  }
  const found = differences(outcome.read, again.outcome.read);
  if (found.length === 0) return undefined;
  return unjudged(unstableMessage(order, found, [id, again.id]));
}

function neverWorks([one, other]: readonly [Run, Run]) {
  const never = one.replies.find(
    ({ name }) => !one.outcome.accepted.includes(name) && !other.outcome.accepted.includes(name),
  );
  if (!never) return undefined;
  const message = `\`${never.name}\` is refused in both orders, so nothing was tried. It ${never.said}`;
  return unjudged(message, never.cause);
}

/** A crash without concurrency. If it counted as normal, it would hide every crash at once. */
function crashesAlone(runs: readonly Run[]) {
  const [found] = runs.flatMap(({ order, replies }) =>
    replies.filter((reply) => reply.crashed).map((reply) => ({ order, reply })),
  );
  if (!found) return undefined;
  return crashed(crashedAloneMessage(found.order, found.reply), found.reply.cause);
}

const median = (values: readonly number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.slice((sorted.length - 1) >> 1, (sorted.length >> 1) + 1);
  return middle.reduce((sum, value) => sum + value, 0) / middle.length;
};

/** Runs each order twice, one operation after the other. */
export const learn = (script: Script, operations: Operations) =>
  Effect.gen(function* () {
    const both = Effect.all([
      oneAfterTheOther(script, operations),
      oneAfterTheOther(script, operations.toReversed()),
    ]);
    const first = yield* both;
    yield* Effect.sleep(APART_MS);
    const second = yield* both;
    const problem =
      unstable(first[0], second[0]) ??
      unstable(first[1], second[1]) ??
      neverWorks(first) ??
      (script.allowCrashes ? undefined : crashesAlone([...first, ...second]));
    if (problem) return yield* Effect.fail(problem);
    const durations = [...first, ...second].flatMap((run) => run.durations);
    const learned: Learned = {
      serial: first,
      jitter: Math.max(MIN_JITTER_MS, median(durations)),
    };
    return learned;
  });
