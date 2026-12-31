import { Effect } from 'effect';
import { allowanceOf } from '../budget';
import { isTransportError } from '../classify';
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
  if (settled.threw) {
    return isTransportError(settled.error)
      ? { kind: 'transport' as const, error: settled.error }
      : undefined;
  }
  const answered = ['accepted', 'refused', 'crashed'].includes(outcome.kind);
  return answered ? { kind: 'response' as const, result: settled.value } : undefined;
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
}

/** Waits for the call and then observes, while the fault is still armed. */
const attempt = <Input, Data, Result, State, Seen>(
  { scenario, context, armed, scene }: Submitting<Input, Data, Result, State, Seen>,
  submission: number,
) =>
  Effect.gen(function* () {
    const call = yield* send(() => scenario.run(context), armed, submission);
    const got = shown(call);
    if (!got) return { call };
    const seen = yield* settle(() => scenario.read(context));
    if (seen.threw) {
      scene.fail({ stage: 'read', text: '`read` threw', cause: seen.error });
      return { call };
    }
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
    const first = yield* attempt(submitting, 0);
    const { retryOnce } = submitting.scenario;
    const { made } = first;
    if (!made || !retryOnce) return [first];
    const what = `${submitting.scene.name}: \`retryOnce\``;
    if ((yield* required(what, () => retryOnce(made))) !== true) return [first];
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
    const context: WithData<Data> = yield* prepare(scenario, input, scene.name);
    const arming = { id: context.id, signal: context.signal, admit: scene.admit };
    const { made, report } = yield* underFault(fault, arming, ledger.cleanup, (armed) =>
      attempts({ scenario, context, armed, scene }),
    );
    cover(scene, report);
    rule(
      scene,
      made.map(({ call }) => call),
      report,
      true,
    );
    const history = historyOf(made);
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
    const context: WithData<Data> = yield* prepare(scenario, input, scene.name);
    const arming = { id: context.id, signal: context.signal, admit: () => false };
    const run = (armed: ArmedFault | undefined) => send(() => scenario.run(context), armed, 0);
    const { made: call, report } = yield* underFault(scenario.faults, arming, ledger.cleanup, run);
    yield* accepted(scene, call);
    if (call.settled.threw) return [];
    const [result, durationMs] = [call.settled.value, call.durationMs];
    const state = yield* required(`${scene.name}: \`read\``, () => scenario.read(context));
    const history: History<Result, State> = [{ kind: 'response', result, state, durationMs }];
    yield* verified(scene, () => scenario.verify({ attempts: history, result, state }));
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
) =>
  Effect.gen(function* () {
    const allowance = yield* Effect.sync(() => allowanceOf(scenario.budget, scenario.limits));
    const ledger = openLedger('check.resilience', allowance);
    const cases = Object.entries(scenario.cases);
    if (cases.length === 0) ledger.reasons.add('there are no cases, so nothing was checked');
    ledger.entries.push(...cases.map((one) => controlOf(scenario, ledger, one)));
    return yield* explore(ledger);
  });

/** A healthy run of each case and then the same case under each fault. */
export function resilience<Input, Data, Result, State, Seen = never>(
  scenario: ResilienceScenario<Input, Data, Result, State, Seen>,
): Promise<CheckReport> {
  return atEdge(resilience, scenario.signal, resilienceEffect(scenario));
}
