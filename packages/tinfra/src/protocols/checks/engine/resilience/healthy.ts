import { Effect } from 'effect';
import type { ArmedFault, FaultReport } from '../../fault';
import { underFault } from '../arm';
import {
  accepted,
  keepRejection,
  prepare,
  required,
  rule,
  ruleCut,
  send,
  verified,
} from '../calls';
import type { Call } from '../calls';
import type { Entry, Scene } from '../campaign';
import type { History, WithData } from '../model';
import { faulted } from './replay';
import type { Play, Plays } from './types';

/** One submission on fresh data while the fault only watches: it injects nothing. */
const unbroken = (
  { scenario }: Plays,
  { input, scene }: Play,
  cut: (calls: readonly Call<unknown>[]) => (seen: FaultReport) => void,
  ledger: Plays['ledger'],
) =>
  Effect.gen(function* () {
    const { context, stop } = yield* prepare(scenario, input, scene);
    const arming = { id: context.id, signal: context.signal, admit: () => false };
    const calls: Call<unknown>[] = [];
    const run = (armed: ArmedFault | undefined) =>
      send(scene, () => scenario.run(context), { armed, calls }, 0);
    const holder = { ledger, scene, stop, cut: cut(calls) };
    const { made: call, report } = yield* underFault(scenario.faults, arming, holder, run);
    return { context, call, report };
  });

/** `verify` on what an accepted submission left. */
const holds = (
  { scenario }: Plays,
  context: WithData<unknown>,
  { call, scene }: { readonly call: Call<unknown>; readonly scene: Scene },
) =>
  Effect.gen(function* () {
    if (call.settled.threw) return false;
    const [result, durationMs] = [call.settled.value, call.durationMs];
    const what = `${scene.name}: \`read\``;
    const state = yield* required(scene, what, () => scenario.read(context));
    call.observation.state = state;
    const history: History<unknown, unknown> = [{ kind: 'response', result, state, durationMs }];
    return yield* verified(scene, () => scenario.verify({ attempts: history, result, state }));
  });

interface Faulting {
  readonly input: unknown;
  readonly label: string;
  readonly needs?: Entry;
}

/** The same input again, under the fault that the author chose. */
const chosen = (plays: Plays, { input, label, needs }: Faulting): Entry => ({
  name: `${label}: faulted`,
  ...(needs && { needs }),
  body: (scene) => faulted(plays, plays.scenario.faults, { input, scene }),
});

/** The faulted scenarios of one input, which run only after its healthy one passed. */
function breaking(
  plays: Plays,
  faults: NonNullable<FaultReport['found']>,
  { input, label, needs }: Faulting,
): Entry[] {
  return faults.map((fault, at): Entry => {
    if (fault.target) plays.tried.add(fault.target);
    return {
      // A catalog says what each of its faults breaks; a number alone says nothing.
      name: `${label}: fault ${at + 1}${fault.target ? ` (${fault.target})` : ''}`,
      ...(needs && { needs }),
      body: (scene) => faulted(plays, fault, { input, scene }),
    };
  });
}

/**
 * The healthy run of one case. It plans one scenario for each fault that a catalog found in it, or
 * one for the fault that was given.
 */
export function controlOf(plays: Plays, name: string, input: unknown): Entry {
  const { ledger } = plays;
  const entry: Entry = {
    name: `${name}: control`,
    body: (scene) =>
      Effect.gen(function* () {
        const cut = (calls: readonly Call<unknown>[]) => keepRejection(ledger, scene, calls);
        const { context, call, report } = yield* unbroken(plays, { input, scene }, cut, ledger);
        if (!(yield* accepted(scene, call))) return [];
        yield* holds(plays, context, { call, scene });
        // What a catalog could not see is not covered, however many faults it found.
        if (report.uncovered) ledger.reasons.add(`${name}: ${report.uncovered}`);
        if (report.found?.length === 0) {
          ledger.reasons.add(`${name}: discovery found no call that a fault could break`);
        }
        if (report.found) {
          return breaking(plays, report.found, { input, label: name, needs: entry });
        }
        return [chosen(plays, { input, label: name, needs: entry })];
      }),
  };
  return entry;
}

interface Change {
  readonly name: string;
  readonly input: unknown;
  /** The case as it is written, run again: refusing it now is no answer about a change. */
  readonly original?: boolean;
}

/** What the fault could not cover of a change, which may just make fewer calls than its case. */
function gapOf(name: string, report: FaultReport) {
  const unmatched = Reflect.get(report, '~unmatched') === true;
  const gap = !unmatched && report.uncovered ? `${name}: ${report.uncovered}` : undefined;
  return { unmatched, gap };
}

/** What breaks an accepted change, once it passed healthy. */
function followUps(plays: Plays, { found }: FaultReport, change: Change, unmatched: boolean) {
  const { name, input, original } = change;
  // Without `needs`: a gap leaves the healthy scenario unproven and these still run.
  const after = { input, label: name };
  if (found) {
    const fresh = found.filter(({ target }) => target && !plays.tried.has(target));
    return breaking(plays, fresh, after);
  }
  // The case as it is written was broken already, and where no call matched none can be.
  return original || unmatched ? [] : [chosen(plays, after)];
}

/**
 * The healthy run of an input that the author did not write. The application may refuse it. With a
 * catalog, a call that only this input makes is broken too; a chosen fault is applied to every
 * accepted change.
 */
export function changed(plays: Plays, change: Change): Entry {
  const { name, input, original } = change;
  const { ledger } = plays;
  return {
    name,
    body: (scene) =>
      Effect.gen(function* () {
        const cut = (calls: readonly Call<unknown>[]) => (seen: FaultReport) =>
          ruleCut(scene, calls, seen, () => false);
        const { context, call, report } = yield* unbroken(plays, { input, scene }, cut, ledger);
        const { gap, unmatched } = gapOf(name, report);
        if (call.outcome.kind === 'refused') {
          // The result stays `refused`, which asks for the case to be run again.
          if (gap) ledger.reasons.add(gap);
          if (!original) scene.refuse();
          else scene.doubt(`${name}: refused now, so something ran out: create it in \`given\``);
          return [];
        }
        if (gap) scene.doubt(gap);
        rule(scene, [call], report, false);
        if (call.outcome.kind !== 'accepted') return [];
        if (!(yield* holds(plays, context, { call, scene }))) return [];
        return followUps(plays, report, change, unmatched);
      }),
  };
}
