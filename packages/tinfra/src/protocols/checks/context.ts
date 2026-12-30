/** What a check hands to each scenario, and what its faults may read about it. */
export interface CheckContext {
  readonly id: string;
  readonly signal: AbortSignal;
}

/**
 * The limits an author sets on a check, or a project or binding sets on every check that uses it.
 * The time is a duration: whoever spends it keeps its own monotonic deadline.
 */
export interface Budget {
  readonly maxScenarios?: number;
  readonly maxInjections?: number;
  readonly timeoutMs?: number;
}
