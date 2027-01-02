import { Effect } from 'effect';
import { brief } from '../errors';
import type { Results } from './answers';
import { attempt, invariant, look } from './attempt';
import type { Play } from './attempt';
import { comparable, exposureOf, matches, observedOf, withoutId } from './compare';
import type { Observed } from './compare';
import { differenceLines } from './message';
import type { Reference } from './references';

const MIN_JITTER_MS = 4;

const median = (values: readonly number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.slice((sorted.length - 1) >> 1, (sorted.length >> 1) + 1);
  return middle.reduce((sum, value) => sum + value, 0) / middle.length;
};

export interface Trial {
  readonly name: string;
  readonly number: number;
  readonly attempts: number;
}

interface Broken extends Trial {
  readonly id: string;
  readonly results: Results;
  readonly got: Observed;
}

function neitherOrder(runs: readonly [Reference, Reference], broken: Broken): string {
  const { number, attempts, results, got, id } = broken;
  const names = results.map(({ name }) => name);
  const both = names.map((name) => `\`${name}\``).join(' and ');
  return [
    `Sent at once, ${both} leave a result that neither order leaves (attempt ${number} of ${attempts}).`,
    ...results.map(({ name, label }) => `  ${name}: ${label}`),
    ...differenceLines(runs, got, { id, names }),
  ].join('\n');
}

const sendBoth = <Input, Data, State>(
  play: Play<Input, Data, State>,
  trial: Trial,
  jitter: number,
) =>
  attempt(play, `in attempt ${trial.number} of ${trial.attempts}`, (send) =>
    Effect.forEach(
      [0, 1],
      (at) => Effect.sleep(Math.random() * jitter).pipe(Effect.andThen(send(at))),
      { concurrency: 'unbounded' },
    ),
  );

/** Sends both at once, and compares what is left with the orders that ran under the same faults. */
export const pair = <Input, Data, State>(
  play: Play<Input, Data, State>,
  runs: readonly Reference[],
  trial: Trial,
) =>
  Effect.gen(function* () {
    const [ab, ba] = runs;
    if (!ab || !ba) return;
    const durations = runs.flatMap((run) => run.durations);
    const sent = yield* sendBoth(play, trial, Math.max(MIN_JITTER_MS, median(durations)));
    const { results, context, injections } = sent;
    if (!results) return;
    const { scene } = play;
    const detail = { evidence: 'neither_order', attempt: trial.number };
    const seen = yield* look(play, context, results);
    if (seen.threw) {
      const text = `\`read\` threw after sending both at once (attempt ${trial.number} of ${trial.attempts}): ${brief(seen.error, 10)}`;
      scene.fail({ stage: 'read', text, detail, cause: seen.error });
      scene.halt();
      return;
    }
    if (!(yield* invariant(play, results, seen.value))) scene.halt();
    const got = observedOf(results, withoutId(seen.value, context.id));
    const orders = comparable(exposureOf(injections), [ab, ba]);
    if (matches(orders, got)) return;
    if (orders.length < 2) {
      scene.doubt(
        `${trial.name}: the faults did not reach a pair as they reached both orders, so its result cannot be compared`,
      );
      return;
    }
    const text = neitherOrder([ab, ba], { ...trial, id: context.id, results, got });
    scene.fail({ stage: 'compare', text, detail });
    scene.halt();
  });
