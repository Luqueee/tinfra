import { Effect } from 'effect';
import { atEdge } from '../errors';
import type { CheckReport } from '../errors';
import type { AssertionResult } from '../assertion/eventually';
import type { ArmedFault, Fault, FaultReport } from '../fault';
import { underFault } from './arm';
import {
  accepted,
  cover,
  keepRejection,
  prepare,
  required,
  responded,
  rule,
  ruleCut,
  send,
  settle,
  verified,
} from './calls';
import type { Call } from './calls';
import { openLedger } from './campaign';
import { explore } from './verdict';
import type { Entry, Ledger, Scene } from './campaign';
import type { AnyScenario, Observed, Repetitions, Scenario, Settings } from './model';
import { known, staged } from './stage';

export type IdempotencyVerify<Result, State = never, Seen = never> = Repetitions<Result> &
  Observed<State> & {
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
  /**
   * What must hold: `true` or nothing passes and `false` fails, also through a promise. A block
   * without `return` passes, so enable the lint rule `no-unused-expressions` as an error.
   */
  readonly verify: (
    context: IdempotencyVerify<NoInfer<Result>, NoInfer<State>, NoInfer<Seen>>,
  ) => AssertionResult;
}

interface AnyIdempotency extends AnyScenario {
  readonly faults?: Fault;
  verify(context: IdempotencyVerify<unknown, unknown, unknown>): AssertionResult;
}

const DUPLICATES = ['sequential', 'concurrent'] as const;

interface Play {
  readonly mode: Repetitions<unknown>['mode'];
  readonly input: unknown;
  readonly scene: Scene;
  readonly ledger: Ledger;
}

/** One submission, or two of the same intent, in launch order. */
const submit = <Result>(
  { mode, ledger }: Play,
  one: (submission: number) => Effect.Effect<Call<Result>>,
) =>
  Effect.gen(function* () {
    if (mode === 'concurrent') {
      return yield* Effect.all([one(0), one(1)], { concurrency: 'unbounded' });
    }
    const first = yield* one(0);
    // A refused injection ends the scenario: nothing more is submitted.
    if (mode === 'single' || ledger.spent) return [first];
    return [first, yield* one(1)];
  });

/** What `verify` reads, only when the application answered every submission. */
function repetitions<Result>(
  mode: Repetitions<unknown>['mode'],
  calls: readonly Call<Result>[],
): Repetitions<Result> | undefined {
  const [first, second] = calls.flatMap(({ settled, outcome }) =>
    !settled.threw && responded(outcome) ? [settled] : [],
  );
  if (!first) return undefined;
  if (mode === 'single') return { mode, results: [first.value] };
  return second && { mode, results: [first.value, second.value] };
}

type Playing = AnyIdempotency & ReturnType<typeof staged>;

const play = (scenario: Playing, playing: Play) =>
  Effect.gen(function* () {
    const { mode, input, scene, ledger } = playing;
    const { context, stop } = yield* prepare(scenario, input, scene);
    const control = mode === 'single';
    const { id, signal } = context;
    // The reference observes what a fault can act on and injects nothing.
    const arming = { id, signal, admit: control ? () => false : scene.admit };
    const calls: Call<unknown>[] = [];
    const run = (armed: ArmedFault | undefined) =>
      submit(playing, (n) => send(scene, () => scenario.run(context), { armed, calls }, n));
    const cut = control
      ? keepRejection(ledger, scene, calls)
      : (seen: FaultReport) => ruleCut(scene, calls, seen, () => false);
    const holder = { ledger, scene, stop, cut };
    const { made, report } = yield* underFault(scenario.faults, arming, holder, run);
    if (control) {
      const passed = yield* Effect.forEach(made, (call) => accepted(scene, call));
      if (passed.includes(false)) return;
    } else {
      if (scenario.faults) cover(scene, report);
      rule(scene, made, report, false);
    }
    const sent = repetitions(mode, made);
    if (!sent) return;
    const read = () => scenario.read(context);
    let state: unknown;
    if (control) state = yield* required(scene, `${scene.name}: \`read\``, read);
    else {
      const seen = yield* settle(scene, read);
      if (seen.threw) {
        scene.fail({ stage: 'read', text: '`read` threw', cause: seen.error });
        return;
      }
      state = seen.value;
    }
    const [injected] = control ? [] : report.injections;
    yield* verified(scene, () =>
      scenario.verify({ ...sent, state, ...(injected && { fault: injected.seen }) }),
    );
  });

/** The three modes of one case, the duplicates only after a reference that passed. */
function entriesOf(
  scenario: Playing,
  ledger: Ledger,
  [name, input]: readonly [string, unknown],
): Entry[] {
  const entry = (mode: Repetitions<unknown>['mode'], needs?: Entry): Entry => ({
    name: `${name}: ${mode}`,
    ...(needs && { needs }),
    body: (scene) => Effect.as(play(scenario, { mode, input, scene, ledger }), []),
  });
  const single = entry('single');
  return [single, ...DUPLICATES.map((mode) => entry(mode, single))];
}

export const idempotencyEffect = (declared: AnyIdempotency, cleanup: unknown[]) =>
  Effect.gen(function* () {
    const { scenario, ledger } = yield* Effect.sync(() => {
      known(declared, ['input', 'faults', 'verify']);
      const opened = openLedger('check.idempotency', declared, cleanup);
      return { scenario: staged(declared), ledger: opened };
    });
    const cases = Object.entries(scenario.cases);
    if (cases.length === 0) ledger.reasons.add('there are no cases, so nothing was checked');
    ledger.entries.push(...cases.flatMap((one) => entriesOf(scenario, ledger, one)));
    return yield* explore(ledger);
  });

/**
 * One submission, two in a row and two at once, each on a fresh case. It does not ask for equal
 * answers: `verify` says what must hold.
 */
export function idempotency<
  Input = undefined,
  Data = Input,
  Result = unknown,
  State = never,
  Seen = never,
>(scenario: IdempotencyScenario<Input, Data, Result, State, Seen> & Settings): Promise<CheckReport>;
export function idempotency(scenario: AnyIdempotency): Promise<CheckReport> {
  const cleanup: unknown[] = [];
  const effect = idempotencyEffect(scenario, cleanup);
  return atEdge(idempotency, scenario.signal, effect, cleanup);
}
