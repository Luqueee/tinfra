import { nextPrefix } from './decide';
import type { Exploration, Expected, RunLimits, Scenario } from './model';
import { requirePositiveInteger, run } from './run';

/**
 * Runs a scenario once for every order of its declared operations, depth first, until a run does
 * not complete or `maxRuns` is reached. `exhausted` covers the orders of the declared operations of
 * a scenario that depends only on its state and those orders, not every behavior of the
 * application.
 */
export async function explore<State>(
  scenario: Scenario<State>,
  limits: RunLimits & { readonly maxRuns: number },
): Promise<Exploration> {
  requirePositiveInteger('maxRuns', limits.maxRuns);
  let prefix: readonly Expected[] | undefined = [];
  let runs = 0;
  while (prefix) {
    if (limits.signal?.aborted) return { status: 'cancelled', runs };
    const result = await run(scenario, prefix, limits);
    runs++;
    if (result.status === 'cancelled') return { status: 'cancelled', runs };
    if (result.status !== 'completed') return { status: 'failed', runs, failure: result };
    prefix = nextPrefix(result.journal);
    if (prefix && runs >= limits.maxRuns) return { status: 'run_limit', runs };
  }
  return { status: 'exhausted', runs };
}
