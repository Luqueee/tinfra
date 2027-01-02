import { Effect } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import type { Scene } from '../engine/campaign';
import { brief } from '../errors';
import type { Results } from './answers';
import { attempt, invariant, look } from './attempt';
import type { Play } from './attempt';
import { differences, exposureOf, observedOf, sameExposure, withoutId } from './compare';
import type { Hit, Serial } from './compare';
import { orderName, unstableMessage } from './message';

/** The two runs of an order start this far apart, so that a date in seconds differs too. */
const APART_MS = 1050;

/** One run of one order. */
export interface Reference extends Serial {
  readonly id: string;
  readonly exposure: readonly Hit[];
  readonly results: Results;
  readonly durations: readonly number[];
}

const unjudged = (message: string, cause?: unknown) =>
  new TinfraError('scenario_failed', message, cause === undefined ? undefined : { cause });

/** Why two runs of the same order cannot be trusted. Different exposure only proves nothing. */
function unstable(scene: Scene, one: Reference, again: Reference): TinfraError | undefined {
  const order = orderName(one.order);
  if (!sameExposure(one.exposure, again.exposure)) {
    scene.doubt(`${scene.name}: the faults reached two runs of ${order} differently`);
    return undefined;
  }
  const accepted = (run: Reference, name: string) => run.outcome.accepted.includes(name);
  const changed = one.order.find((name) => accepted(one, name) !== accepted(again, name));
  if (changed !== undefined) {
    return unjudged(
      `Two runs of ${order} differ: \`${changed}\` was accepted in one and refused in the other.`,
    );
  }
  const found = differences(one.outcome.read, again.outcome.read);
  if (found.length === 0) return undefined;
  return unjudged(unstableMessage(one.order, found, [one.id, again.id]));
}

function neverWorks([one, other]: readonly [Reference, Reference]) {
  const never = one.results.find(({ name, ok }) => !ok && !other.outcome.accepted.includes(name));
  if (!never) return undefined;
  return unjudged(
    `\`${never.name}\` is refused in both orders, so nothing was tried. It ${never.label}.`,
  );
}

/** Once both orders ran twice: whether they can be what pairs are compared with. */
function trusted(scene: Scene, runs: readonly Reference[]): TinfraError | undefined {
  const [ab, ba, abAgain, baAgain] = runs;
  if (!ab || !ba || !abAgain || !baAgain) return undefined;
  return unstable(scene, ab, abAgain) ?? unstable(scene, ba, baAgain) ?? neverWorks([ab, ba]);
}

/** Run `number` of the four: A then B, B then A, and both once more. Kept in `runs`. */
export const reference = <Input, Data, State>(
  play: Play<Input, Data, State>,
  runs: Reference[],
  number: number,
) =>
  Effect.gen(function* () {
    const { scene, names } = play;
    if (number === 2) yield* Effect.sleep(APART_MS);
    const places = number % 2 === 0 ? [0, 1] : [1, 0];
    const order = places.map((at) => names[at] ?? '');
    const where = `in ${orderName(order)}, without sending both at once`;
    const sent = yield* attempt(play, where, (send) => Effect.forEach(places, send));
    const { results, context, injections, durations, clean } = sent;
    if (!results) return;
    const seen = yield* look(play, context, results);
    // What is wrong with an answer is already the finding, and may be why `read` throws.
    if (!clean) return;
    if (seen.threw) {
      const message = `\`read\` threw while learning ${orderName(order)}: ${brief(seen.error)}`;
      yield* Effect.fail(unjudged(message, seen.error));
      return;
    }
    const without = `The invariant fails without sending both at once, in ${orderName(order)}`;
    if (!(yield* invariant(play, results, seen.value, without))) {
      scene.halt();
      return;
    }
    const outcome = observedOf(results, withoutId(seen.value, context.id));
    const exposure = exposureOf(injections);
    runs.push({ order, outcome, id: context.id, exposure, results, durations });
    const problem = trusted(scene, runs);
    if (problem) yield* Effect.fail(problem);
  });
