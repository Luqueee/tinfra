import { Effect } from 'effect';
import { isTransportError } from '../classify';
import { atEdge } from '../errors';
import type { CheckReport } from '../errors';
import type { AssertionResult } from '../eventually';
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
import { explore, openLedger } from './campaign';
import type { Entry, Ledger, Scene } from './campaign';
import type { Attempt, History, Scenario, WithData } from './model';

export interface ResilienceVerify<Result, State, Seen> {
  readonly attempts: History<Result, State>;
  /** The final result and the state after it. */
  readonly result: Result;
  readonly state: State;
  /** What the first injection saw. Absent in the control. */
  readonly fault?: Seen;
}

export interface ResilienceScenario<Input, Data, Result, State, Seen> extends Scenario<
  Input,
  Data,
  Result,
  State
> {
  readonly faults: Fault<Seen>;
  /** Asked once, after the first attempt. Only `true` sends the same intent again. */
  readonly retryOnce?: (attempt: Attempt<NoInfer<Result>, NoInfer<State>>) => boolean;
  readonly verify: (
    context: ResilienceVerify<NoInfer<Result>, NoInfer<State>, NoInfer<Seen>>,
  ) => AssertionResult;
}

/** What an attempt shows: a response, a call that got none, or nothing that can be judged. */
function shown<Result>({ settled, outcome }: Call<Result>) {
  const value = settled.threw ? settled.error : settled.value;
  if (isTransportError(value)) return { kind: 'transport' as const, error: value };
  if (settled.threw || !responded(outcome)) return undefined;
  return { kind: 'response' as const, result: settled.value };
}

interface Play<Input> {
  readonly input: Input;
  readonly scene: Scene;
  readonly ledger: Ledger;
}

interface Submitting<Input, Data, Result, State, Seen> {
  readonly scenario: ResilienceScenario<Input, Data, Result, State, Seen>;
  readonly context: WithData<Data>;
  readonly armed: ArmedFault | undefined;
  readonly scene: Scene;
  readonly ledger: Ledger;
  /** Each call by its submission, put here as it answers. */
  readonly calls: Call<Result>[];
}

/** Waits for the call and then observes, while the fault is still armed. */
const attempt = <Input, Data, Result, State, Seen>(
  { scenario, context, armed, scene, calls }: Submitting<Input, Data, Result, State, Seen>,
  submission: number,
) =>
  Effect.gen(function* () {
    const call = yield* send(scene, () => scenario.run(context), { armed, calls }, submission);
    const got = shown(call);
    if (!got) return { call };
    const seen = yield* settle(scene, () => scenario.read(context));
    if (seen.threw) {
      scene.fail({ stage: 'read', text: '`read` threw', cause: seen.error });
      return { call };
    }
    call.observation.state = seen.value;
    const made: Attempt<Result, State> = {
      ...got,
      state: seen.value,
      durationMs: call.durationMs,
    };
    return { call, made };
  });

/** The first attempt, and at most one replay that `retryOnce` asked for. */
const attempts = <Input, Data, Result, State, Seen>(
  submitting: Submitting<Input, Data, Result, State, Seen>,
) =>
  Effect.gen(function* () {
    const { scenario, scene, ledger } = submitting;
    const first = yield* attempt(submitting, 0);
    const { retryOnce } = scenario;
    const { made } = first;
    // A refused injection ends the scenario: nothing more is submitted.
    if (!made || !retryOnce || ledger.spent) return [first];
    const what = `${scene.name}: \`retryOnce\``;
    // Unknown, whatever the types say: only a literal `true` may send a write again.
    const wanted: unknown = yield* required(scene, what, () => retryOnce(made));
    if (wanted !== true) return [first];
    return [first, yield* attempt(submitting, 1)];
  });

/** The final result and the whole history, only when the last attempt got a response. */
function historyOf<Result, State>(tried: readonly { readonly made?: Attempt<Result, State> }[]) {
  const [first, second] = tried.map(({ made }) => made);
  if (!first) return undefined;
  const last = tried.length > 1 ? second : first;
  if (last?.kind !== 'response') return undefined;
  const history: History<Result, State> = second ? [first, second] : [first];
  return { attempts: history, result: last.result, state: last.state };
}

const faulted = <Input, Data, Result, State, Seen>(
  scenario: ResilienceScenario<Input, Data, Result, State, Seen>,
  fault: Fault<Seen>,
  { input, scene, ledger }: Play<Input>,
) =>
  Effect.gen(function* () {
    const { context, stop } = yield* prepare(scenario, input, scene);
    const arming = { id: context.id, signal: context.signal, admit: scene.admit };
    const calls: Call<Result>[] = [];
    const replaceable = (submission: number) => submission === 0 && !!scenario.retryOnce;
    const cut = (seen: FaultReport) => ruleCut(scene, calls, seen, replaceable);
    const holder = { ledger, scene, stop, cut };
    const { made, report } = yield* underFault(fault, arming, holder, (armed) =>
      attempts({ scenario, context, armed, scene, ledger, calls }),
    );
    cover(scene, report);
    rule(
      scene,
      made.map(({ call }) => call),
      report,
      true,
    );
    // Without the replay that a refused injection stopped, `verify` would judge half a history.
    const history = ledger.spent ? undefined : historyOf(made);
    if (!history) return [];
    const [injected] = report.injections;
    yield* verified(scene, () =>
      scenario.verify({ ...history, ...(injected && { fault: injected.seen }) }),
    );
    return [];
  });

/**
 * The healthy run of one case, which injects nothing. It returns the faulted scenarios: one for
 * each fault that a catalog found in it, or one for the fault that was given.
 */
const control = <Input, Data, Result, State, Seen>(
  scenario: ResilienceScenario<Input, Data, Result, State, Seen>,
  name: string,
  { input, scene, ledger, self }: Play<Input> & { readonly self: () => Entry },
) =>
  Effect.gen(function* () {
    const { context, stop } = yield* prepare(scenario, input, scene);
    const arming = { id: context.id, signal: context.signal, admit: () => false };
    const calls: Call<Result>[] = [];
    const run = (armed: ArmedFault | undefined) =>
      send(scene, () => scenario.run(context), { armed, calls }, 0);
    const holder = { ledger, scene, stop, cut: keepRejection(ledger, scene, calls) };
    const { made: call, report } = yield* underFault(scenario.faults, arming, holder, run);
    if (!(yield* accepted(scene, call)) || call.settled.threw) return [];
    const [result, durationMs] = [call.settled.value, call.durationMs];
    const read = () => scenario.read(context);
    const state = yield* required(scene, `${scene.name}: \`read\``, read);
    call.observation.state = state;
    const history: History<Result, State> = [{ kind: 'response', result, state, durationMs }];
    yield* verified(scene, () => scenario.verify({ attempts: history, result, state }));
    // What a catalog could not see is not covered, however many faults it found.
    if (report.uncovered) ledger.reasons.add(`${name}: ${report.uncovered}`);
    if (report.found?.length === 0) {
      ledger.reasons.add(`${name}: discovery found no call that a fault could break`);
    }
    const planned = report.found
      ? report.found.map((fault, at) => ({ fault, label: `${name}: fault ${at + 1}` }))
      : [{ fault: scenario.faults, label: `${name}: faulted` }];
    return planned.map(({ fault, label }): Entry => ({
      name: label,
      needs: self(),
      body: (next) => faulted(scenario, fault, { input, scene: next, ledger }),
    }));
  });

function controlOf<Input, Data, Result, State, Seen>(
  scenario: ResilienceScenario<Input, Data, Result, State, Seen>,
  ledger: Ledger,
  [name, input]: readonly [string, Input],
): Entry {
  const entry: Entry = {
    name: `${name}: control`,
    body: (scene) => control(scenario, name, { input, scene, ledger, self: () => entry }),
  };
  return entry;
}

export const resilienceEffect = <Input, Data, Result, State, Seen>(
  scenario: ResilienceScenario<Input, Data, Result, State, Seen>,
  cleanup: unknown[],
) =>
  Effect.gen(function* () {
    const ledger = yield* Effect.sync(() => openLedger('check.resilience', scenario, cleanup));
    const cases = Object.entries(scenario.cases);
    if (cases.length === 0) ledger.reasons.add('there are no cases, so nothing was checked');
    ledger.entries.push(...cases.map((one) => controlOf(scenario, ledger, one)));
    return yield* explore(ledger);
  });

/** A healthy run of each case and then the same case under each fault. */
export function resilience<Input, Data, Result, State, Seen = never>(
  scenario: ResilienceScenario<Input, Data, Result, State, Seen>,
): Promise<CheckReport> {
  const cleanup: unknown[] = [];
  const effect = resilienceEffect(scenario, cleanup);
  return atEdge(resilience, scenario.signal, effect, cleanup);
}
