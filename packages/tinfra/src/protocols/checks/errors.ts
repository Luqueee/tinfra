import { stripVTControlCharacters } from 'node:util';
import { Cause, Effect, Exit } from 'effect';
import { TinfraError } from '../../runtime/errors';
import { blameCaller } from '../../runtime/resources';
import type { CheckFinding } from '../../runtime/resources';

export type ScenarioResult = 'passed' | 'failed' | 'unproven' | 'interrupted' | 'not_started';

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
}

export type CheckReport = CheckEvidence & ({ readonly verdict: 'passed' } | CheckFinding);

/** A check that did not pass, with what it found. */
export class CheckError extends TinfraError {
  constructor(
    readonly report: CheckEvidence & CheckFinding,
    message: string,
    /** What could not be restored, beside the failure. */
    readonly cleanup: readonly unknown[],
    options?: ErrorOptions,
  ) {
    super(report.verdict === 'failed' ? 'check_failed' : 'check_incomplete', message, options);
    this.name = 'CheckError';
  }
}

/** The start of an error message, without colours. */
export function brief(error: unknown, lines = 1): string {
  const text = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
  const kept = text.split('\n').filter((line) => line.trim() !== '');
  return kept.slice(0, lines).join('\n') || 'failed without a message';
}

/**
 * Runs a check at its Promise edge: cancellation rejects with the reason of the signal, and a
 * `TinfraError` points at the line that called `entry`.
 */
export async function atEdge<A>(
  entry: (...args: never[]) => unknown,
  signal: AbortSignal | undefined,
  effect: Effect.Effect<A, unknown>,
): Promise<A> {
  const blame = blameCaller(entry);
  signal?.throwIfAborted();
  const exit = await Effect.runPromiseExit(effect, signal ? { signal } : undefined);
  if (Exit.isSuccess(exit)) return exit.value;
  if (signal?.aborted) throw signal.reason;
  throw blame(Cause.squash(exit.cause));
}
