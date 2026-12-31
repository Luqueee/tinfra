import { randomBytes } from 'node:crypto';
import { Clock, Effect, Exit } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import { outcomeOf } from '../classify';
import type { CheckContext } from '../context';
import { brief } from '../errors';
import { assess } from '../eventually';
import type { ArmedFault, Fault, FaultArming, FaultReport } from '../fault';
import type { Outcome } from '../outcome';
import type { Failure, Scene } from './campaign';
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
}

/** Awaits a callback of the author, keeping what it returned or threw. */
export const settle = <T>(callback: () => T | Promise<T>) =>
  Effect.promise(async (): Promise<Settled<T>> => {
    try {
      return { threw: false, value: await callback() };
    } catch (error) {
      return { threw: true, error };
    }
  });

const broken = (what: string, error: unknown) =>
  new TinfraError('scenario_failed', `${what} failed: ${brief(error)}`, { cause: error });

/** A callback without which the check cannot go on. */
export const required = <T>(what: string, callback: () => T | Promise<T>) =>
  Effect.flatMap(settle(callback), (done) =>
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
  name: string,
) =>
  Effect.gen(function*() {
    const controller = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (made, exit) =>
        Effect.sync(() => {
          if (Exit.isSuccess(exit)) return;
          made.abort(
            signal?.reason ?? new TinfraError('timeout', 'the check stopped the scenario'),
          );
        }),
    );
    const context: CheckContext = {
      id: `t${randomBytes(6).toString('hex')}`,
      signal: controller.signal,
    };
    const data = yield* required(`${name}: \`given\``, () => given({ ...context, input }));
    return { ...context, data } satisfies WithData<Data>;
  });

/** One submission, through the fault when one is armed. */
export const send = <Result>(
  run: () => Result | Promise<Result>,
  armed: ArmedFault | undefined,
  submission: number,
) =>
  Effect.gen(function*() {
    const began = yield* Clock.monotonicTimeNanos;
    const settled = yield* settle(armed ? () => armed.submit(submission, async () => run()) : run);
    const durationMs = Number((yield* Clock.monotonicTimeNanos) - began) / 1e6;
    const outcome = settled.threw
      ? outcomeOf(settled.error, true)
      : outcomeOf(settled.value, false);
    return { settled, outcome, durationMs } satisfies Call<Result>;
  });

const arm = <Seen>(fault: Fault<Seen>, arming: FaultArming, cleanup: unknown[]) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: () => fault.arm(arming),
      catch: (error) => (error instanceof TinfraError ? error : broken('arming the fault', error)),
    }),
    (armed) =>
      Effect.promise(() =>
        armed.release().catch((error: unknown) => {
          cleanup.push(error);
        }),
      ),
  );

/** Calls while the fault is armed, and what it did, read once it is released. */
export const underFault = <Seen, A, E, R>(
  fault: Fault<Seen> | undefined,
  arming: FaultArming,
  cleanup: unknown[],
  calls: (armed: ArmedFault | undefined) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function*() {
    if (!fault) {
      const report: FaultReport<Seen> = { injections: [] };
      return { made: yield* calls(undefined), report };
    }
    const { made, armed } = yield* Effect.scoped(
      Effect.gen(function*() {
        const held = yield* arm(fault, arming, cleanup);
        return { made: yield* calls(held), armed: held };
      }),
    );
    return { made, report: yield* Effect.sync(() => armed.report()) };
  });

/** The healthy reference must be accepted, or nothing that follows means anything. */
export const accepted = (scene: Scene, { settled, outcome }: Call<unknown>) =>
  Effect.gen(function*() {
    if (!settled.threw && outcome.kind === 'accepted') return;
    const message = `${scene.name}: the reference run was not accepted: ${outcome.label}.`;
    const cause = settled.threw ? settled.error : undefined;
    return yield* Effect.fail(
      new TinfraError('scenario_failed', message, cause === undefined ? undefined : { cause }),
    );
  });

/** A fault that could not act, or did not, leaves the scenario unproven. */
export function cover(scene: Scene, { uncovered, injections }: FaultReport<unknown>): void {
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
  const settled = calls[submission]?.settled;
  const cause = settled?.threw ? settled.error : undefined;
  const who = calls.length > 1 ? `submission ${submission + 1} ` : '';
  const said = cause === undefined ? '' : `: ${brief(cause)}`;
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
    cause,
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

/** Records what the answers of one scenario mean, given what the fault did. */
export function rule<Result>(
  scene: Scene,
  calls: readonly Call<Result>[],
  { injections }: FaultReport<unknown>,
  replayed: boolean,
): void {
  const answers = calls.map(({ outcome, settled }, submission) => ({
    submission,
    outcome,
    threw: settled.threw,
    replayed: replayed && submission < calls.length - 1,
  }));
  const got = answers.map(({ outcome }) => outcome.label).join(' and ');
  for (const ruling of judge(answers, injections)) record(scene, ruling, calls, got);
}

/** Runs the assertion of the author and returns whether it held. */
export const verified = (scene: Scene, verify: () => unknown) =>
  Effect.gen(function*() {
    const seen = yield* assess('`verify`', verify);
    if (seen.kind === 'invalid') {
      return yield* Effect.fail(new TinfraError('scenario_failed', `${scene.name}: ${seen.said}.`));
    }
    if (seen.kind === 'held') return true;
    scene.fail({ stage: 'verify', text: seen.said, cause: seen.cause });
    return false;
  });
