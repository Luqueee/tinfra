import { Clock, Effect, Option } from 'effect';
import { exhausted } from '../budget';
import { brief, CheckError } from '../errors';
import type { CheckEvidence, CheckReport, ScenarioResult } from '../errors';
import { playAll } from './campaign';
import type { Ledger } from './campaign';

/** One line for each failure, or for each group of them. */
function told(failures: Ledger['failures']): string[] {
  const groups = new Map<unknown, { readonly line: string; count: number }>();
  for (const one of failures) {
    const key = one.group ?? one;
    const seen = groups.get(key);
    if (seen) seen.count += 1;
    else groups.set(key, { line: `  ${one.scenario}: ${one.text}`, count: 1 });
  }
  return [...groups.values()].map(({ line, count }) =>
    count > 1 ? `${line} (in ${count} scenarios)` : line,
  );
}

const proven = (result: ScenarioResult) => result === 'passed' || result === 'refused';

function summary(ledger: Ledger, { scenarios }: CheckEvidence): string {
  const all = told(ledger.failures);
  const lines = all.slice(0, 8);
  const more = all.length - lines.length;
  if (more > 0) lines.push(`  … and ${more} more`);
  lines.push(...ledger.cleanup.map((error) => `  A fault could not be released: ${brief(error)}`));
  if (ledger.seed !== undefined) lines.push(`  The small changes used seed ${ledger.seed}.`);
  const open = scenarios.filter(({ result }) => !proven(result) && result !== 'failed');
  if (ledger.reasons.size === 0 && open.length === 0) return lines.join('\n');
  const count = (result: ScenarioResult) => scenarios.filter((one) => one.result === result).length;
  const names = open.slice(0, 8).map(({ name, result }) => `${name} (${result})`);
  if (open.length > names.length) names.push(`and ${open.length - names.length} more`);
  lines.push(
    ...[...ledger.reasons].map((reason) => `  ${reason}`),
    `  ${count('passed')} of ${scenarios.length} planned scenarios passed.`,
    ...(names.length > 0 ? [`  Not proven: ${names.join(', ')}.`] : []),
  );
  return lines.join('\n');
}

// Anything can be thrown, `undefined` too: the presence of a cause is what counts.
function causeOf({ failures, cleanup }: Ledger): ErrorOptions | undefined {
  const failed = failures.find((one) => 'cause' in one);
  if (failed) return { cause: failed.cause };
  return cleanup.length > 0 ? { cause: cleanup[0] } : undefined;
}

function foundBy({ failures, cleanup }: Ledger) {
  const attempts = new Map(failures.map((one) => [one.scenario, one.attempts]));
  const traces = [...attempts].map(([scenario, seen]) => ({ scenario, attempts: seen }));
  return { cleanup, traces };
}

function failureOf(ledger: Ledger, evidence: CheckEvidence): CheckError | undefined {
  const { failures, reasons, cleanup, check } = ledger;
  if (failures.length > 0) {
    const violations = failures.map(({ scenario, stage, detail }) => ({
      scenario,
      stage,
      ...detail,
    }));
    const report = { ...evidence, verdict: 'failed' as const, violations };
    const message = `${check} failed:\n${summary(ledger, evidence)}`;
    return new CheckError(report, message, foundBy(ledger), causeOf(ledger));
  }
  // A failed release stops the check: alone, it is the failure that the edge reports, not what it
  // left unrun.
  const complete = evidence.scenarios.every(({ result }) => proven(result));
  if (reasons.size === 0 && (complete || cleanup.length > 0)) return undefined;
  const reason = [...reasons].join('; ') || 'not every planned scenario ran';
  const report = { ...evidence, verdict: 'incomplete' as const, reason };
  const message = `${check} is incomplete, which is not success:\n${summary(ledger, evidence)}`;
  return new CheckError(report, message, foundBy(ledger), causeOf(ledger));
}

/** A violation wins over what stayed unproven, and only everything proven is a pass. */
function conclude(ledger: Ledger, elapsedMs: number) {
  const evidence: CheckEvidence = {
    scenarios: ledger.entries.map(({ name, result = 'not_started' }) => ({ name, result })),
    injections: ledger.injections,
    ...(ledger.seed !== undefined && { seed: ledger.seed }),
    excused: ledger.excused,
    elapsedMs,
  };
  const failure = ledger.invalid ?? failureOf(ledger, evidence);
  if (failure) return Effect.fail(failure);
  return Effect.succeed<CheckReport>({ ...evidence, verdict: 'passed' });
}

/** Plays the planned scenarios within the time budget and says what that proves. */
export const explore = (ledger: Ledger) =>
  Effect.gen(function* () {
    const began = yield* Clock.monotonicTimeNanos;
    const { value } = ledger.allowance.timeoutMs;
    ledger.deadline = began + BigInt(value) * 1_000_000n;
    const done = yield* Effect.timeoutOption(playAll(ledger), value);
    if (Option.isNone(done)) {
      const limit = exhausted('timeoutMs', ledger.allowance.timeoutMs);
      ledger.reasons.add(`${limit}, and give the test a longer timeout than that`);
    }
    const elapsed = (yield* Clock.monotonicTimeNanos) - began;
    return yield* conclude(ledger, Math.round(Number(elapsed) / 1e6));
  });
