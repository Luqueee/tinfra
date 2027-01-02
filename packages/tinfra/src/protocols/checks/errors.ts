import { stripVTControlCharacters } from 'node:util';
import { Cause, Effect, Exit } from 'effect';
import { tagError, TinfraError } from '../../runtime/errors';
import { blameCaller } from '../../runtime/resources';
import type { CheckFinding } from '../../runtime/resources';
import type { Outcome } from './outcome/model';

export type ScenarioResult =
  | 'passed'
  | 'failed'
  /** A small change of the input that the application refused. */
  | 'refused'
  | 'unproven'
  | 'interrupted'
  | 'not_started';

export interface Excuse {
  readonly scenario: string;
  /** What the application answered, and why it did not fail the check. */
  readonly answer: string;
  readonly fault: string;
}

export interface CheckEvidence {
  /** Every planned scenario. What discovery never reached is not listed, so there is no total. */
  readonly scenarios: readonly { readonly name: string; readonly result: ScenarioResult }[];
  readonly injections: number;
  readonly excused: readonly Excuse[];
  readonly elapsedMs: number;
  /** Of the small changes: the same seed and input give the same ones. */
  readonly seed?: number;
}

export type CheckReport = CheckEvidence & ({ readonly verdict: 'passed' } | CheckFinding);

/** One submission as it happened, with the values of the test as they were. */
export type Observation = {
  readonly submission: number;
  readonly outcome: Outcome;
  readonly durationMs: number;
  /** What `read` returned after it, when it ran. */
  state?: unknown;
} & ({ readonly result: unknown } | { readonly error: unknown });

export interface Trace {
  readonly scenario: string;
  readonly attempts: readonly Observation[];
}

interface Found {
  /** What could not be restored, beside the failure. */
  readonly cleanup: readonly unknown[];
  readonly traces: readonly Trace[];
}

/** A check that did not pass, with what it found. */
export class CheckError extends TinfraError {
  static {
    tagError(this, 'CheckError');
  }

  // Private: the states and results of a test are not printed, serialized or sent out.
  readonly #traces: readonly Trace[];
  readonly cleanup: readonly unknown[];

  constructor(
    readonly report: CheckEvidence & CheckFinding,
    message: string,
    { cleanup, traces }: Found,
    options?: ErrorOptions,
  ) {
    super(report.verdict === 'failed' ? 'check_failed' : 'check_incomplete', message, options);
    this.name = 'CheckError';
    this.cleanup = cleanup;
    this.#traces = traces;
  }

  /** Every attempt of each scenario that failed, for code to read. */
  get traces(): readonly Trace[] {
    return this.#traces;
  }
}

/** The start of an error message, without colours. Any value can be thrown, also a hostile one. */
export function brief(error: unknown, lines = 1): string {
  try {
    const said = String(error instanceof Error ? error.message : error);
    const kept = stripVTControlCharacters(said)
      .split('\n')
      .filter((line) => line.trim() !== '');
    return kept.slice(0, lines).join('\n') || 'failed without a message';
  } catch {
    return 'a value that cannot be shown';
  }
}

/** Nothing else failed, so what could not be released is the failure. */
function unreleased(cleanup: readonly unknown[]): TinfraError {
  const cause = cleanup.length === 1 ? cleanup[0] : new AggregateError(cleanup);
  const why = cleanup.map((error) => brief(error)).join('; ');
  return new TinfraError('resource_failed', `A fault could not be released: ${why}`, { cause });
}

/**
 * The `CheckError` of this check lists what was not released itself. Any other failure, also the
 * `CheckError` of another check that cancelled this one, is followed by it.
 */
function withCleanup(failure: unknown, cleanup: readonly unknown[]): unknown {
  if (cleanup.length === 0 || (CheckError.is(failure) && failure.cleanup === cleanup)) {
    return failure;
  }
  const all = [failure, ...cleanup];
  return new AggregateError(all, 'Execution and cleanup failed', { cause: failure });
}

/**
 * Runs a check at its Promise edge: cancellation rejects with the reason of the signal, and a
 * `TinfraError` points at the line that called `entry`. What could not be released is never lost.
 */
export async function atEdge<A>(
  entry: (...args: never[]) => unknown,
  signal: AbortSignal | undefined,
  effect: Effect.Effect<A, unknown>,
  cleanup: readonly unknown[] = [],
): Promise<A> {
  const blame = blameCaller(entry);
  signal?.throwIfAborted();
  const exit = await Effect.runPromiseExit(effect, signal ? { signal } : undefined);
  // What was cancelled is no success, also when the last callback is the one that cancelled.
  if (signal?.aborted) throw withCleanup(signal.reason, cleanup);
  if (Exit.isFailure(exit)) {
    const thrown: unknown = Cause.squash(exit.cause);
    throw withCleanup(TinfraError.is(thrown) ? blame(thrown) : thrown, cleanup);
  }
  if (cleanup.length > 0) throw blame(unreleased(cleanup));
  return exit.value;
}
