import { Effect } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import { openLedger } from '../engine/campaign';
import type { Prepare, Settings } from '../engine/model';
import { casesOf, known } from '../engine/stage';
import { explore } from '../engine/verdict';
import type { Entry, Ledger, Scene } from '../engine/campaign';
import { atEdge } from '../errors';
import type { CheckReport } from '../errors';
import type { Play } from './attempt';
import type { ConcurrencyScenario, Operation, PairScript, ReadyScript } from './model';
import { pair } from './pair';
import { reference } from './references';
import type { Reference } from './references';

const ATTEMPTS = 100;
/** They are all planned before the first one runs. */
const MAX_ATTEMPTS = 10_000;

type Operations<Data> = readonly (readonly [name: string, operation: Operation<Data>])[];

/** Rejects, before anything is done, what is not a pair to try. */
function operationsOf<Input, Data, State>(script: PairScript<Input, Data, State>) {
  const operations: Operations<Data> = Object.entries(script.run);
  const attempts = script.attempts ?? ATTEMPTS;
  if (operations.length !== 2) {
    const message = `\`run\` needs exactly two operations, and has ${operations.length}.`;
    return Effect.fail(new TinfraError('scenario_failed', message));
  }
  if (!Number.isInteger(attempts) || attempts <= 0 || attempts > MAX_ATTEMPTS) {
    const message = `\`attempts\` must be a positive integer up to ${MAX_ATTEMPTS}, not ${attempts}.`;
    return Effect.fail(new TinfraError('scenario_failed', message));
  }
  return Effect.succeed({ operations, attempts });
}

interface Plan<Input, Data, State> {
  readonly script: ReadyScript<Input, Data, State>;
  readonly ledger: Ledger;
  readonly operations: Operations<Data>;
  readonly attempts: number;
}

/** Both orders twice, each after the one before passed, and then the pairs. */
function entriesOf<Input, Data, State>(
  plan: Plan<Input, Data, State>,
  [name, input]: readonly [string, Input],
): Entry[] {
  const { script, ledger, attempts } = plan;
  const names = plan.operations.map(([one]) => one);
  const operations = plan.operations.map(([, one]) => one);
  const runs: Reference[] = [];
  const play = (scene: Scene): Play<Input, Data, State> => ({
    script,
    ledger,
    scene,
    input,
    names,
    operations,
  });
  const learning: Entry[] = [];
  for (const [number, places] of [
    [0, 1],
    [1, 0],
    [0, 1],
    [1, 0],
  ].entries()) {
    const order = places.map((at) => names[at]).join(' then ');
    const needs = learning.at(-1);
    learning.push({
      name: `${name}: ${order}${number > 1 ? ' again' : ''}`,
      ...(needs && { needs }),
      body: (scene) => Effect.as(reference(play(scene), runs, number), []),
    });
  }
  const needs = learning.at(-1);
  const pairs = Array.from({ length: attempts }, (_, index): Entry => {
    const trial = { name, number: index + 1, attempts };
    return {
      name: `${name}: at once ${trial.number}`,
      ...(needs && { needs }),
      body: (scene) => Effect.as(pair(play(scene), runs, trial), []),
    };
  });
  return [...learning, ...pairs];
}

/** Without `given` the input is the data. */
function ready(script: AnyPairs): ReadyScript<unknown, unknown, unknown> {
  const given = (context: Prepare<unknown>) =>
    script.given ? script.given(context) : context.input;
  return { ...script, read: script.read.bind(script), given };
}

type AnyPairs = PairScript<unknown, unknown, unknown>;

export const concurrencyEffect = (script: AnyPairs, cleanup: unknown[]) =>
  Effect.gen(function* () {
    yield* Effect.sync(() => {
      known(script, ['input', 'faults', 'verify', 'attempts']);
    });
    const checked = yield* operationsOf(script);
    const ledger = yield* Effect.sync(() => openLedger('check.concurrency', script, cleanup));
    const plan = { script: ready(script), ledger, ...checked };
    const cases = Object.entries(casesOf(script));
    if (cases.length === 0) ledger.reasons.add('there are no cases, so nothing was checked');
    for (const one of cases) ledger.entries.push(...entriesOf(plan, one));
    return yield* explore(ledger);
  });

/**
 * Two operations: one after the other in both orders, twice each, and then at once. It fails when
 * a pair leaves what neither order leaves, when `verify` does not hold or when an operation
 * crashes. Nothing is sent again.
 */
export function concurrency<
  Input = undefined,
  Data = Input,
  Returns = Record<string, unknown>,
  State = unknown,
>(scenario: ConcurrencyScenario<Input, Data, Returns, State> & Settings): Promise<CheckReport>;
export function concurrency(scenario: PairScript<unknown, unknown, unknown>): Promise<CheckReport> {
  const cleanup: unknown[] = [];
  const effect = concurrencyEffect(scenario, cleanup);
  // Not returned at once: a tail call would drop this frame, and with it the line of the caller in Bun.
  const verdict = atEdge(concurrency, scenario.signal, effect, cleanup);
  return verdict;
}
