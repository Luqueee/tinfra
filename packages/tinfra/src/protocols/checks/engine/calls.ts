import { randomBytes } from 'node:crypto';
import { Clock, Effect, Exit } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import { isTransportError, outcomeOf } from '../outcome/classify';
import type { CheckContext } from '../context';
import { brief } from '../errors';
import { assess } from '../assertion/eventually';
import type { Observation } from '../errors';
import type { ArmedFault, FaultReport } from '../fault';
import type { Outcome } from '../outcome/model';
import type { Failure, Ledger, Scene } from './campaign';
import { judge } from './judge';
import type { Ruling } from './judge';
import type { Prepare, WithData } from './model';

export type Settled<T> =
  | { readonly threw: false; readonly value: T }
  | { readonly threw: true; readonly error: unknown };

export interface Call<Result> {
  readonly settled: Settled<Result>;
  readonly outcome: Outcome;
  readonly durationMs: number;
  /** The same submission as it is kept beside a failure. */
  readonly observation: Observation;
}

/** Whether the application answered: only then is there a result for `verify`. */
export const responded = ({ kind }: Outcome) =>
  kind === 'accepted' || kind === 'refused' || kind === 'crashed';

/** Awaits a callback of the author, keeping what it returned or threw. */
const invoke = <T>(callback: () => T | Promise<T>) =>
  Effect.promise(async (): Promise<Settled<T>> => {
    try {
      return { threw: false, value: await callback() };
    } catch (error) {
      return { threw: true, error };
    }
  });

export const settle = <T>(scene: Scene, callback: () => T | Promise<T>) =>
  Effect.andThen(scene.inTime, invoke(callback));

export const broken = (what: string, error: unknown) =>
  new TinfraError('scenario_failed', `${what} failed: ${brief(error)}`, { cause: error });

/** A callback without which the check cannot go on. */
export const required = <T>(scene: Scene, what: string, callback: () => T | Promise<T>) =>
  Effect.flatMap(settle(scene, callback), (done) =>
    done.threw ? Effect.fail(broken(what, done.error)) : Effect.succeed(done.value),
  );

/** A new scenario: its id, its cancellation signal and what `given` created for it. */
export const prepare = <Input, Data>(
  {
    given,
    signal,
  }: {
    readonly given: (context: Prepare<Input>) => Data | Promise<Data>;
    readonly signal?: AbortSignal;
  },
  input: Input,
  scene: Scene,
) =>
  Effect.gen(function* () {
    const controller = yield* Effect.sync(() => new AbortController());
    const stop = () =>
      controller.abort(
        signal?.aborted
          ? signal.reason
          : new TinfraError('timeout', 'the check stopped the scenario'),
      );
    yield* Effect.addFinalizer((exit) => (Exit.isSuccess(exit) ? Effect.void : Effect.sync(stop)));
    const context: CheckContext = {
      id: `t${randomBytes(6).toString('hex')}`,
      signal: controller.signal,
    };
    const prepared = () => given({ ...context, input });
    const data = yield* required(scene, `${scene.name}: \`given\``, prepared);
    return { context: { ...context, data } satisfies WithData<Data>, stop };
  });

/** One submission, through the fault when one is armed, kept in `calls` once it answers. */
export const send = <Result>(
  scene: Scene,
  run: () => Result | Promise<Result>,
  { armed, calls }: { readonly armed: ArmedFault | undefined; readonly calls: Call<Result>[] },
  submission: number,
) =>
  Effect.gen(function* () {
    yield* scene.inTime;
    const began = yield* Clock.monotonicTimeNanos;
    const settled = yield* invoke(armed ? () => armed.submit(submission, async () => run()) : run);
    const durationMs = Math.round(Number((yield* Clock.monotonicTimeNanos) - began) / 1e6);
    const outcome = settled.threw
      ? outcomeOf(settled.error, true)
      : outcomeOf(settled.value, false);
    const got = settled.threw ? { error: settled.error } : { result: settled.value };
    const observation: Observation = { submission, outcome, durationMs, ...got };
    scene.observe(observation);
    const call: Call<Result> = { settled, outcome, durationMs, observation };
    calls[submission] = call;
    return call;
  });

/** Why nothing that follows the healthy reference can mean anything. A cancelled one says nothing. */
function rejection(scene: Scene, { settled, outcome }: Call<unknown>): TinfraError | undefined {
  if (outcome.kind === 'cancelled' || (!settled.threw && outcome.kind === 'accepted')) {
    return undefined;
  }
  const thrown = raised(settled);
  const said = thrown ? `: ${brief(thrown.cause)}` : '';
  // Returned, the refusal would reach `verify`: say so, as the other scenarios do.
  const hint =
    settled.threw && outcome.kind === 'refused'
      ? ' It was thrown, so `verify` has no result: return it, for example with `.result`.'
      : '';
  const message = `${scene.name}: the reference run was not accepted: ${outcome.label}${said}.${hint}`;
  return new TinfraError('scenario_failed', message, thrown);
}

/**
 * Whether the healthy reference was accepted: a cancelled one is not, and anything else fails the
 * check as itself.
 */
export const accepted = (scene: Scene, call: Call<unknown>) =>
  Effect.gen(function* () {
    const rejected = rejection(scene, call);
    if (rejected) return yield* Effect.fail(rejected);
    if (call.outcome.kind !== 'cancelled') return true;
    scene.doubt(`${scene.name}: the reference run was cancelled`);
    return false;
  });

/** For a reference cut short after it answered: its rejection is still how the check ends. */
export const keepRejection =
  (ledger: Ledger, scene: Scene, calls: readonly Call<unknown>[]) => () => {
    const [reference] = calls;
    ledger.invalid ??= reference && rejection(scene, reference);
  };

/** What was thrown, or the adapter's error that was returned: the cause of its failure. */
function raised(settled: Settled<unknown> | undefined): { readonly cause: unknown } | undefined {
  if (settled?.threw) return { cause: settled.error };
  return settled && isTransportError(settled.value) ? { cause: settled.value } : undefined;
}

/** A fault that could not act, or did not, leaves the scenario unproven. */
export function cover(scene: Scene, { uncovered, injections }: FaultReport): void {
  if (uncovered) scene.doubt(`${scene.name}: ${uncovered}`);
  else if (injections.length === 0) {
    scene.doubt(`${scene.name}: the fault was not applied to any call`);
  }
}

type Failed = Extract<Ruling, { kind: 'failed' }>;

function violation(
  { answer: { submission, outcome }, why, fault }: Failed,
  calls: readonly Call<unknown>[],
  got: string,
): Failure {
  const thrown = raised(calls[submission]?.settled);
  const who = calls.length > 1 ? `submission ${submission + 1} ` : '';
  const said = thrown ? `: ${brief(thrown.cause)}` : '';
  const after = fault ? ` (after ${fault})` : '';
  return {
    stage: 'run',
    text: `${who}${outcome.label}${said}: ${why}${after}. The answers were ${got}.`,
    detail: {
      submission: submission + 1,
      outcome: outcome.kind,
      answer: outcome.label,
      ...(fault && { fault }),
    },
    ...thrown,
  };
}

function record(scene: Scene, ruling: Ruling, calls: readonly Call<unknown>[], got: string): void {
  if (ruling.kind === 'failed') return scene.fail(violation(ruling, calls, got));
  const { submission, outcome } = ruling.answer;
  const who = calls.length > 1 ? `submission ${submission + 1} ` : '';
  const answer = `${who}${outcome.label}`;
  if (ruling.kind === 'cancelled') return scene.doubt(`${scene.name}: ${answer} was cancelled`);
  if (ruling.kind === 'excused') return scene.excuse(answer, ruling.fault);
  const missing = `passing needs ${ruling.fault} to excuse ${answer}, and nothing proves which submission it reached`;
  return scene.doubt(`${scene.name}: the answers were ${got}: ${missing}`);
}

/** The rulings of the calls that answered, indexed by submission. */
function judged(
  calls: readonly Call<unknown>[],
  injections: FaultReport['injections'],
  replaced: (submission: number) => boolean,
) {
  // `flatMap` skips the submissions that did not answer and keeps the numbers of the others.
  const answers = calls.flatMap(({ outcome, settled }, submission) => ({
    submission,
    outcome,
    threw: settled.threw,
    replayed: replaced(submission),
  }));
  const got = answers.map(({ outcome }) => outcome.label).join(' and ');
  return { got, rulings: judge(answers, injections) };
}

/** Records what the answers of one scenario mean, given what the fault did. */
export function rule<Result>(
  scene: Scene,
  calls: readonly Call<Result>[],
  { injections }: FaultReport,
  replayed: boolean,
): readonly Ruling[] {
  const replaced = (submission: number) => replayed && submission < calls.length - 1;
  const { got, rulings } = judged(calls, injections, replaced);
  for (const ruling of rulings) record(scene, ruling, calls, got);
  return rulings;
}

/**
 * For a scenario cut short before `rule`: what has answered may already prove a violation, and only
 * that is recorded. `replaceable` says whether a replay that never answered could still clear a
 * lost answer of a submission.
 */
export function ruleCut(
  scene: Scene,
  calls: readonly Call<unknown>[],
  { injections }: FaultReport,
  replaceable: (submission: number) => boolean,
): void {
  const { got, rulings } = judged(calls, injections, replaceable);
  for (const ruling of rulings) {
    if (ruling.kind === 'failed') record(scene, ruling, calls, got);
  }
}

/** Runs the assertion of the author and returns whether it held. */
export const verified = (scene: Scene, verify: () => unknown) =>
  Effect.gen(function* () {
    yield* scene.inTime;
    const seen = yield* assess('`verify`', verify);
    if (seen.kind === 'invalid') {
      return yield* Effect.fail(new TinfraError('scenario_failed', `${scene.name}: ${seen.said}.`));
    }
    if (seen.kind === 'held') return true;
    scene.fail({
      stage: 'verify',
      text: seen.said,
      ...('cause' in seen && { cause: seen.cause }),
    });
    return false;
  });
