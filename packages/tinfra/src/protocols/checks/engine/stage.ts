import { TinfraError } from '../../../runtime/errors';
import type { AnyScenario, Prepare, Staged, WithData } from './model';

/** What every scenario may say, and what Tinfra itself sets on a check. */
const SHARED = ['cases', 'given', 'run', 'read', 'budget', 'signal'];
const SETTINGS = ['limits', 'cleanupTimeoutMs'];

/** A misspelled option would be ignored, and the check would pass without it. */
export function known(scenario: object, options: readonly string[]): void {
  const allowed = new Set([...SHARED, ...SETTINGS, ...options]);
  const unknown = Object.keys(scenario).filter((name) => !allowed.has(name));
  if (unknown.length === 0) return;
  const named = unknown.map((name) => `\`${name}\``).join(', ');
  const message = `Unknown option: ${named}. This check takes ${[...SHARED, ...options].join(', ')}.`;
  throw new TinfraError('scenario_failed', message);
}

/** Without `cases` there is one scenario, named after what it was given. */
export function casesOf({
  input,
  cases,
}: Pick<AnyScenario, 'input' | 'cases'>): Readonly<Record<string, unknown>> {
  if (cases === undefined) return { [input === undefined ? 'scenario' : 'input']: input };
  if (input === undefined) return cases;
  throw new TinfraError('scenario_failed', 'Give `input` or `cases`, not both.');
}

export const staged = <Scenario extends AnyScenario>(scenario: Scenario): Scenario & Staged => ({
  ...scenario,
  cases: casesOf(scenario),
  given: (context: Prepare<unknown>) => (scenario.given ? scenario.given(context) : context.input),
  read: (context: WithData<unknown>) => scenario.read?.(context),
});
