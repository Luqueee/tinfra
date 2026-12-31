import { Clock, Effect, Option } from 'effect';
import type { Scope } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import { exhausted } from '../budget';
import type { Allowance } from '../budget';
import { CheckError } from '../errors';
import type { CheckEvidence, CheckReport, Excuse, ScenarioResult } from '../errors';

export interface Failure {
  readonly stage: 'run' | 'read' | 'verify';
  /** For the message only: it may quote an error of the author. */
  readonly text: string;
  /** Names and codes only: what may leave the process. */
  readonly detail?: Readonly<Record<string, string | number>>;
  readonly cause?: unknown;
}

export interface Scene {
  readonly name: string;
  fail(failure: Failure): void;
  /** This scenario proves nothing, for this reason. */
  doubt(reason: string): void;
  excuse(answer: string, fault: string): void;
  /** Takes one injection from the budget of the whole check. */
  admit(): boolean;
}

export interface Entry {
  readonly name: string;
  /** The control that must pass before this one runs. */
  readonly needs?: Entry;
  /** Runs the scenario and returns what it discovered to run after it. */
  readonly body: (scene: Scene) => Effect.Effect<readonly Entry[], TinfraError, Scope.Scope>;
  result?: ScenarioResult;
}

export interface Ledger {
  /** As the message names it: `check.idempotency`. */
  readonly check: string;
  readonly allowance: Allowance;
  readonly entries: Entry[];
  readonly failures: (Failure & { readonly scenario: string })[];
  readonly excused: Excuse[];
  readonly reasons: Set<string>;
  /** Why releasing a fault failed. Nothing else is started after one. */
  readonly cleanup: unknown[];
  injections: number;
  /** An injection was asked for and the budget had none left. */
  spent: boolean;
}

export const openLedger = (check: string, allowance: Allowance): Ledger => ({
  check,
  allowance,
  entries: [],
  failures: [],
  excused: [],
  reasons: new Set(),
  cleanup: [],
  injections: 0,
  spent: false,
});

function admit(ledger: Ledger): boolean {
  if (ledger.injections < ledger.allowance.maxInjections.value) {
    ledger.injections += 1;
    return true;
  }
  ledger.spent = true;
  ledger.reasons.add(exhausted('maxInjections', ledger.allowance.maxInjections));
  return false;
}

const play = (ledger: Ledger, entry: Entry) =>
  Effect.gen(function*() {
    let failed = false;
    let doubted = false;
    const scene: Scene = {
      name: entry.name,
      fail: (failure) => {
        failed = true;
        ledger.failures.push({ ...failure, scenario: entry.name });
      },
      doubt: (reason) => {
        doubted = true;
        ledger.reasons.add(reason);
      },
      excuse: (answer, fault) => ledger.excused.push({ scenario: entry.name, answer, fault }),
      admit: () => admit(ledger),
    };
    entry.result = 'interrupted';
    ledger.entries.push(...(yield* Effect.scoped(entry.body(scene))));
    if (failed) entry.result = 'failed';
    else if (!ledger.spent) entry.result = doubted ? 'unproven' : 'passed';
  });

/** Why nothing more may start, if that is so. */
function halted(ledger: Ledger, started: number): boolean {
  if (ledger.spent || ledger.cleanup.length > 0) return true;
  if (started < ledger.allowance.maxScenarios.value) return false;
  ledger.reasons.add(exhausted('maxScenarios', ledger.allowance.maxScenarios));
  return true;
}

/** One scenario at a time. The list grows with what discovery finds. */
const playAll = (ledger: Ledger) =>
  Effect.gen(function*() {
    let started = 0;
    for (const entry of ledger.entries) {
      if (entry.needs && entry.needs.result !== 'passed') continue;
      if (halted(ledger, started)) return;
      started += 1;
      yield* play(ledger, entry);
    }
  });

function summary(ledger: Ledger, { scenarios }: CheckEvidence): string {
  const lines = ledger.failures.slice(0, 8).map((one) => `  ${one.scenario}: ${one.text}`);
  const more = ledger.failures.length - lines.length;
  if (more > 0) lines.push(`  … and ${more} more`);
  const open = scenarios.filter(({ result }) => result !== 'passed' && result !== 'failed');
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

function failureOf(ledger: Ledger, evidence: CheckEvidence): CheckError | undefined {
  const { failures, reasons, cleanup, check } = ledger;
  const causes = { cause: failures.find((one) => one.cause !== undefined)?.cause ?? cleanup[0] };
  if (failures.length > 0) {
    const violations = failures.map(({ scenario, stage, detail }) => ({
      scenario,
      stage,
      ...detail,
    }));
    const report = { ...evidence, verdict: 'failed' as const, violations };
    const message = `${check} failed:\n${summary(ledger, evidence)}`;
    return new CheckError(report, message, cleanup, causes);
  }
  // A failed release stops the check: alone, it is the failure, not what it left unrun.
  const complete = evidence.scenarios.every(({ result }) => result === 'passed');
  if (reasons.size === 0 && (complete || cleanup.length > 0)) return undefined;
  const reason = [...reasons].join('; ') || 'not every planned scenario ran';
  const report = { ...evidence, verdict: 'incomplete' as const, reason };
  const message = `${check} is incomplete, which is not success:\n${summary(ledger, evidence)}`;
  return new CheckError(report, message, cleanup, causes);
}

/** A violation wins over what stayed unproven, and only everything proven is a pass. */
function conclude(ledger: Ledger, elapsedMs: number) {
  const evidence: CheckEvidence = {
    scenarios: ledger.entries.map(({ name, result = 'not_started' }) => ({ name, result })),
    injections: ledger.injections,
    excused: ledger.excused,
    elapsedMs,
  };
  const failure = failureOf(ledger, evidence);
  if (failure) return Effect.fail(failure);
  if (ledger.cleanup.length > 0) {
    const message = `${ledger.check}: a fault could not be released.`;
    return Effect.fail(new TinfraError('resource_failed', message, { cause: ledger.cleanup[0] }));
  }
  return Effect.succeed<CheckReport>({ ...evidence, verdict: 'passed' });
}

/** Plays the planned scenarios within the time budget and says what that proves. */
export const explore = (ledger: Ledger) =>
  Effect.gen(function*() {
    const began = yield* Clock.monotonicTimeNanos;
    const { value } = ledger.allowance.timeoutMs;
    const done = yield* Effect.timeoutOption(playAll(ledger), value);
    if (Option.isNone(done)) {
      const limit = exhausted('timeoutMs', ledger.allowance.timeoutMs);
      ledger.reasons.add(`${limit}, and give the test a longer timeout than that`);
    }
    const elapsed = (yield* Clock.monotonicTimeNanos) - began;
    return yield* conclude(ledger, Number(elapsed) / 1e6);
  });
