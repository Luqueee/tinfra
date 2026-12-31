import { Effect } from 'effect';
import { allowanceOf } from '../budget';
import { atEdge } from '../errors';
import type { CheckReport } from '../errors';
import type { AssertionResult } from '../eventually';
import type { ArmedFault, Fault } from '../fault';
import {
  accepted,
  cover,
  prepare,
  required,
  rule,
  send,
  settle,
  underFault,
  verified,
} from './calls';
import type { Call } from './calls';
import { explore, openLedger } from './campaign';
import type { Entry, Ledger, Scene } from './campaign';
import type { Repetitions, Scenario, WithData } from './model';

export type IdempotencyVerify<Result, State, Seen> = Repetitions<Result> & {
  readonly state: State;
  /** What the first injection saw. */
  readonly fault?: Seen;
};

export interface IdempotencyScenario<Input, Data, Result, State, Seen> extends Scenario<
  Input,
  Data,
  Result,
  State
> {
  readonly faults?: Fault<Seen>;
  readonly verify: (
    context: IdempotencyVerify<NoInfer<Result>, NoInfer<State>, NoInfer<Seen>>,
  ) => AssertionResult;
}

const DUPLICATES = ['sequential', 'concurrent'] as const;

interface Play<Input> {
  readonly mode: Repetitions<unknown>['mode'];
  readonly input: Input;
  readonly scene: Scene;
  readonly ledger: Ledger;
}

/** One submission, or two of the same intent, in launch order. */
const submit = <Result>(
  mode: Repetitions<unknown>['mode'],
  one: (submission: number) => Effect.Effect<Call<Result>>,
) =>
  mode === 'single'
    ? Effect.map(one(0), (call) => [call])
    : Effect.all([one(0), one(1)], { concurrency: mode === 'concurrent' ? 'unbounded' : 1 });

/** What `verify` reads, only when every submission returned. */
function repetitions<Result>(
  mode: Repetitions<unknown>['mode'],
  calls: readonly Call<Result>[],
): Repetitions<Result> | undefined {
  const [first, second] = calls.flatMap(({ settled }) => (settled.threw ? [] : [settled]));
  if (!first) return undefined;
  if (mode === 'single') return { mode, results: [first.value] };
  return second && { mode, results: [first.value, second.value] };
}

const play = <Input, Data, Result, State, Seen>(
  scenario: IdempotencyScenario<Input, Data, Result, State, Seen>,
  { mode, input, scene, ledger }: Play<Input>,
) =>
  Effect.gen(function* () {
    const context: WithData<Data> = yield* prepare(scenario, input, scene.name);
    const control = mode === 'single';
    const { id, signal } = context;
    // The reference observes what a fault can act on and injects nothing.
    const arming = { id, signal, admit: control ? () => false : scene.admit };
    const run = (armed: ArmedFault | undefined) =>
      submit(mode, (n) => send(() => scenario.run(context), armed, n));
    const { made, report } = yield* underFault(scenario.faults, arming, ledger.cleanup, run);
    if (control) yield* Effect.forEach(made, (call) => accepted(scene, call), { discard: true });
    else {
      if (scenario.faults) cover(scene, report);
      rule(scene, made, report, false);
    }
    const sent = repetitions(mode, made);
    if (!sent) return;
    const read = () => scenario.read(context);
    let state: State;
    if (control) state = yield* required(`${scene.name}: \`read\``, read);
    else {
      const seen = yield* settle(read);
      if (seen.threw) return scene.fail({ stage: 'read', text: '`read` threw', cause: seen.error });
      state = seen.value;
    }
    const [injected] = control ? [] : report.injections;
    yield* verified(scene, () =>
      scenario.verify({ ...sent, state, ...(injected && { fault: injected.seen }) }),
    );
  });

/** The three modes of one case, the duplicates only after a reference that passed. */
function entriesOf<Input, Data, Result, State, Seen>(
  scenario: IdempotencyScenario<Input, Data, Result, State, Seen>,
  ledger: Ledger,
  [name, input]: readonly [string, Input],
): Entry[] {
  const entry = (mode: Repetitions<unknown>['mode'], needs?: Entry): Entry => ({
    name: `${name}: ${mode}`,
    ...(needs && { needs }),
    body: (scene) => Effect.as(play(scenario, { mode, input, scene, ledger }), []),
  });
  const single = entry('single');
  return [single, ...DUPLICATES.map((mode) => entry(mode, single))];
}

export const idempotencyEffect = <Input, Data, Result, State, Seen>(
  scenario: IdempotencyScenario<Input, Data, Result, State, Seen>,
) =>
  Effect.gen(function* () {
    const allowance = yield* Effect.sync(() => allowanceOf(scenario.budget, scenario.limits));
    const ledger = openLedger('check.idempotency', allowance);
    const cases = Object.entries(scenario.cases);
    if (cases.length === 0) ledger.reasons.add('there are no cases, so nothing was checked');
    ledger.entries.push(...cases.flatMap((one) => entriesOf(scenario, ledger, one)));
    return yield* explore(ledger);
  });

/**
 * One submission, two in a row and two at once, each on a fresh case. It does not ask for equal
 * answers: `verify` says what must hold.
 */
export function idempotency<Input, Data, Result, State, Seen = never>(
  scenario: IdempotencyScenario<Input, Data, Result, State, Seen>,
): Promise<CheckReport> {
  return atEdge(idempotency, scenario.signal, idempotencyEffect(scenario));
}
