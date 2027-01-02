import { Effect } from 'effect';
import { isTransportError } from '../../outcome/classify';
import type { ArmedFault, Fault, FaultReport } from '../../fault';
import { underFault } from '../arm';
import {
  cover,
  prepare,
  required,
  responded,
  rule,
  ruleCut,
  send,
  settle,
  verified,
} from '../calls';
import type { Call } from '../calls';
import type { Ruling } from '../judge';
import type { Ledger, Scene } from '../campaign';
import type { Attempt, History, WithData } from '../model';
import type { Play, Playing, Plays } from './types';

/** What an attempt shows: a response, a call that got none, or nothing that can be judged. */
function shown({ settled, outcome }: Call<unknown>) {
  const value = settled.threw ? settled.error : settled.value;
  if (isTransportError(value)) return { kind: 'transport' as const, error: value };
  if (settled.threw || !responded(outcome)) return undefined;
  return { kind: 'response' as const, result: settled.value };
}

interface Submitting {
  readonly scenario: Playing;
  readonly context: WithData<unknown>;
  readonly armed: ArmedFault | undefined;
  readonly scene: Scene;
  readonly ledger: Ledger;
  /** Each call by its submission, put here as it answers. */
  readonly calls: Call<unknown>[];
}

/** Waits for the call and then observes, while the fault is still armed. */
const attempt = ({ scenario, context, armed, scene, calls }: Submitting, submission: number) =>
  Effect.gen(function* () {
    const call = yield* send(scene, () => scenario.run(context), { armed, calls }, submission);
    const got = shown(call);
    if (!got) return { call };
    const seen = yield* settle(scene, () => scenario.read(context));
    if (seen.threw) {
      scene.fail({ stage: 'read', text: '`read` threw', cause: seen.error });
      return { call, unread: true };
    }
    call.observation.state = seen.value;
    const made: Attempt<unknown, unknown> = {
      ...got,
      state: seen.value,
      durationMs: call.durationMs,
    };
    return { call, made };
  });

/** The first attempt, and at most one replay that `retryOnce` asked for. */
const attempts = (submitting: Submitting) =>
  Effect.gen(function* () {
    const { scenario, scene, ledger } = submitting;
    const first = yield* attempt(submitting, 0);
    const { made } = first;
    // A refused injection ends the scenario: nothing more is submitted.
    if (!made || !scenario.retryOnce || ledger.spent) return [first];
    const what = `${scene.name}: \`retryOnce\``;
    // Unknown, whatever the types say: only a literal `true` may send a write again.
    const wanted: unknown = yield* required(scene, what, () => scenario.retryOnce?.(made));
    if (wanted !== true) return [first];
    return [first, yield* attempt(submitting, 1)];
  });

/**
 * Declaring `retryOnce` demands that the client ends with an accepted answer, also when a fault
 * explains the last one. A submission that already failed, or was cancelled, says nothing more.
 */
function demandRecovery(
  { scenario, ledger }: Plays,
  scene: Scene,
  made: Effect.Success<ReturnType<typeof attempts>>,
  rulings: readonly Ruling[],
): void {
  const last = made.at(-1);
  // A refused injection stopped the replay: there is no last attempt to judge.
  if (!scenario.retryOnce || ledger.spent || !last || 'unread' in last) return;
  const { kind, label } = last.call.outcome;
  if (kind === 'accepted' || kind === 'cancelled') return;
  const submission = made.length - 1;
  if (rulings.some((one) => one.kind === 'failed' && one.answer.submission === submission)) return;
  scene.fail({
    stage: 'run',
    text: `the client did not recover: its last attempt ${label}`,
    detail: { evidence: 'not_recovered', answer: label },
  });
}

/** The final result and the whole history, only when the last attempt got a response. */
function historyOf(tried: readonly { readonly made?: Attempt<unknown, unknown> }[]) {
  const [first, second] = tried.map(({ made }) => made);
  if (!first) return undefined;
  const last = tried.length > 1 ? second : first;
  if (last?.kind !== 'response') return undefined;
  const history: History<unknown, unknown> = second ? [first, second] : [first];
  return { attempts: history, result: last.result, state: last.state };
}

export const faulted = (plays: Plays, fault: Fault, { input, scene }: Play) =>
  Effect.gen(function* () {
    const { scenario, ledger } = plays;
    const { context, stop } = yield* prepare(scenario, input, scene);
    const arming = { id: context.id, signal: context.signal, admit: scene.admit };
    const calls: Call<unknown>[] = [];
    const replaceable = (submission: number) => submission === 0 && !!scenario.retryOnce;
    const cut = (seen: FaultReport) => ruleCut(scene, calls, seen, replaceable);
    const holder = { ledger, scene, stop, cut };
    const { made, report } = yield* underFault(fault, arming, holder, (armed) =>
      attempts({ scenario, context, armed, scene, ledger, calls }),
    );
    cover(scene, report);
    const answered = made.map(({ call }) => call);
    demandRecovery(plays, scene, made, rule(scene, answered, report, true));
    // Without the replay that a refused injection stopped, `verify` would judge half a history.
    const history = ledger.spent ? undefined : historyOf(made);
    if (!history) return [];
    const [injected] = report.injections;
    yield* verified(scene, () =>
      scenario.verify({ ...history, ...(injected && { fault: injected.seen }) }),
    );
    return [];
  });
