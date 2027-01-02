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

/** The faulted scenarios of one input, which run only after its healthy one passed. */
function breaking(
  plays: Plays,
  faults: NonNullable<FaultReport['found']>,
  { input, label, needs }: { readonly input: unknown; readonly label: string; needs: Entry },
): Entry[] {
  return faults.map((fault, at): Entry => {
    if (fault.target) plays.tried.add(fault.target);
    return {
      // A catalog says what each of its faults breaks; a number alone says nothing.
      name: `${label}: fault ${at + 1}${fault.target ? ` (${fault.target})` : ''}`,
      needs,
      body: (scene) => faulted(plays, fault, { input, scene }),
    };
  });
}

/**
 * The healthy run of one case. It plans one scenario for each fault that a catalog found in it, or
 * one for the fault that was given.
 */
export function controlOf(plays: Plays, name: string, input: unknown): Entry {
  const { scenario, ledger } = plays;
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
        const chosen: Entry = {
          name: `${name}: faulted`,
          needs: entry,
          body: (next) => faulted(plays, scenario.faults, { input, scene: next }),
        };
        return [chosen];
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

/**
 * The healthy run of an input that the author did not write. The application may refuse it. With a
 * catalog, a call that only this input makes is broken too.
 */
export function changed(plays: Plays, { name, input, original }: Change): Entry {
  const { ledger, tried } = plays;
  const entry: Entry = {
    name,
    body: (scene) =>
      Effect.gen(function* () {
        const cut = (calls: readonly Call<unknown>[]) => (seen: FaultReport) =>
          ruleCut(scene, calls, seen, () => false);
        const { context, call, report } = yield* unbroken(plays, { input, scene }, cut, ledger);
        if (call.outcome.kind === 'refused') {
          if (!original) scene.refuse();
          else scene.doubt(`${name}: refused now, so something ran out: create it in \`given\``);
          return [];
        }
        rule(scene, [call], report, false);
        if (call.outcome.kind !== 'accepted') return [];
        if (!(yield* holds(plays, context, { call, scene }))) return [];
        const fresh = report.found?.filter(({ target }) => target && !tried.has(target)) ?? [];
        return breaking(plays, fresh, { input, label: name, needs: entry });
      }),
  };
  return entry;
}
