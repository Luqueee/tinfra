import { Effect } from 'effect';
import { atEdge } from '../../errors';
import type { CheckReport } from '../../errors';
import { openLedger } from '../campaign';
import { explore } from '../verdict';
import type { Settings } from '../model';
import { known, staged } from '../stage';
import { controlOf } from './healthy';
import type { AnyResilience, ResilienceScenario } from './types';
import { checked, variations } from './vary';

const opened = (declared: AnyResilience, cleanup: unknown[]) => {
  known(declared, ['input', 'faults', 'retryOnce', 'vary', 'verify']);
  // First, as what a borrowed target allows depends on the count.
  const vary = declared.vary && checked(declared.vary);
  const ledger = openLedger('check.resilience', declared, cleanup);
  return { plays: { scenario: staged(declared), ledger, tried: new Set<string>() }, vary };
};

export const resilienceEffect = (declared: AnyResilience, cleanup: unknown[]) =>
  Effect.gen(function* () {
    const { plays, vary } = yield* Effect.sync(() => opened(declared, cleanup));
    const { ledger, scenario } = plays;
    const cases = Object.entries(scenario.cases).map(([name, input]) => {
      return { name, input, control: controlOf(plays, name, input) };
    });
    if (cases.length === 0) ledger.reasons.add('there are no cases, so nothing was checked');
    ledger.entries.push(...cases.map(({ control }) => control));
    if (vary) {
      ledger.seed = vary.seed;
      ledger.later = variations(plays, vary, cases);
    }
    return yield* explore(ledger);
  });

/** A healthy run of each case and then the same case under each fault. */
export function resilience<
  Input = undefined,
  Data = Input,
  Result = unknown,
  State = never,
  Seen = never,
>(scenario: ResilienceScenario<Input, Data, Result, State, Seen> & Settings): Promise<CheckReport>;
export function resilience(scenario: AnyResilience): Promise<CheckReport> {
  const cleanup: unknown[] = [];
  const effect = resilienceEffect(scenario, cleanup);
  return atEdge(resilience, scenario.signal, effect, cleanup);
}
