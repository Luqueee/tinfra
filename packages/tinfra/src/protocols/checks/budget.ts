import { TinfraError } from '../../runtime/errors';
import type { Budget } from './context';

/** What a project or a binding caps. `source` names where, as in `limits of binding "billing"`. */
export interface Limit {
  readonly source: string;
  readonly budget: Budget;
}

export interface Ceiling {
  readonly value: number;
  readonly from: string;
}

export type Allowance = { readonly [Key in keyof Budget]-?: Ceiling };

export const DEFAULT_BUDGET: Required<Budget> = {
  maxScenarios: 500,
  maxInjections: 5000,
  timeoutMs: 120_000,
};

/** How long releasing may take in one check, in all. */
export const DEFAULT_CLEANUP_MS = 60_000;

/** The longest delay that a timer can hold. */
export const MAX_DURATION_MS = 2_147_483_647;

const OWN = '`budget`';

/** A public duration is a whole number of milliseconds that a timer can hold. */
export const isDuration = (value: number): boolean =>
  Number.isInteger(value) && value > 0 && value <= MAX_DURATION_MS;

function validate(budget: Budget, source: string): void {
  for (const key of ['maxScenarios', 'maxInjections', 'timeoutMs'] as const) {
    const value = budget[key];
    if (value === undefined) continue;
    const duration = key === 'timeoutMs';
    if (duration ? isDuration(value) : Number.isSafeInteger(value) && value > 0) continue;
    const kind = duration ? `integer up to ${MAX_DURATION_MS}` : 'integer';
    throw new TinfraError(
      'scenario_failed',
      `${source}: \`${key}\` must be a positive ${kind}, not ${value}.`,
    );
  }
}

export function cleanupOf(timeoutMs = DEFAULT_CLEANUP_MS): number {
  if (isDuration(timeoutMs)) return timeoutMs;
  throw new TinfraError(
    'scenario_failed',
    `\`cleanupTimeoutMs\` must be a positive integer up to ${MAX_DURATION_MS}, not ${timeoutMs}.`,
  );
}

/** The lowest limit wins, asking for more than it is refused, and it never raises a default. */
function ceiling(key: keyof Budget, own: Budget, limits: readonly Limit[]): Ceiling {
  let lowest: Ceiling | undefined;
  for (const { source, budget } of limits) {
    const value = budget[key];
    if (value !== undefined && (!lowest || value < lowest.value)) lowest = { value, from: source };
  }
  const asked = own[key];
  if (asked === undefined) {
    const value = DEFAULT_BUDGET[key];
    return lowest && lowest.value < value ? lowest : { value, from: 'the default' };
  }
  if (lowest && asked > lowest.value) {
    throw new TinfraError(
      'scenario_failed',
      `${OWN} asks for ${key} ${asked}, and the ${lowest.from} allow ${lowest.value}.`,
    );
  }
  return { value: asked, from: OWN };
}

/** What one check may spend. Throws before any work when the request cannot be granted. */
export function allowanceOf(own: Budget = {}, limits: readonly Limit[] = []): Allowance {
  validate(own, OWN);
  for (const { source, budget } of limits) validate(budget, source);
  return {
    maxScenarios: ceiling('maxScenarios', own, limits),
    maxInjections: ceiling('maxInjections', own, limits),
    timeoutMs: ceiling('timeoutMs', own, limits),
  };
}

/** Says which limit ran out and what to change. */
export function exhausted(key: keyof Budget, { value, from }: Ceiling): string {
  const raise =
    from === OWN || from === 'the default' ? `raise \`budget.${key}\`` : 'raise it where declared';
  return `${key} ${value} (${from}) reached: ${raise}`;
}
