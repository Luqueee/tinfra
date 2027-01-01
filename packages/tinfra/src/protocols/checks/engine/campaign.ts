import { Clock, Effect, Option } from 'effect';
import type { Scope } from 'effect';
import type { TinfraError } from '../../../runtime/errors';
import { allowanceOf, cleanupOf, exhausted } from '../budget';
import type { Allowance } from '../budget';
import { brief, CheckError } from '../errors';
import type { CheckEvidence, CheckReport, Excuse, Observation, ScenarioResult } from '../errors';
import type { Scenario } from './model';

export interface Failure {
  readonly stage: 'run' | 'read' | 'verify';
  /** For the message only: it may quote an error of the author. */
  readonly text: string;
  /** Names and codes only: what may leave the process. */
  readonly detail?: Readonly<Record<string, string | number>>;
  readonly cause?: unknown;
  /** Failures that share it are one line of the message, with the number of scenarios. */
  readonly group?: string;
}

export interface Scene {
  readonly name: string;
  fail(failure: Failure): void;
  /** This scenario proves nothing, for this reason. */
  doubt(reason: string): void;
  excuse(answer: string, fault: string): void;
  /** Takes one injection from the budget of the whole check. */
  readonly admit: () => boolean;
  /** Starts no further scenario: what this one proved needs no more of them. */
  halt(): void;
  /** Keeps a submission beside the failures of this scenario. */
  observe(observation: Observation): void;
  /**
   * Comes before every step: it waits for ever once nothing more may start, until the timer or the
   * cancellation that is due interrupts it. A blocked event loop delays both.
   */
  readonly inTime: Effect.Effect<void>;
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
  readonly signal: AbortSignal | undefined;
  readonly entries: Entry[];
  readonly failures: (Failure & {
    readonly scenario: string;
    readonly attempts: readonly Observation[];
  })[];
  readonly excused: Excuse[];
  readonly reasons: Set<string>;
  /** Why releasing a fault failed. Nothing else is started after one. */
  readonly cleanup: unknown[];
  /** What is left of the time that all releases of the check share. */
  cleanupLeftMs: number;
  /** When exploring ends, on the monotonic clock. */
  deadline: bigint;
  injections: number;
  /** An injection was asked for and the budget had none left. */
  spent: boolean;
  /** A scenario asked to start no further one. */
  halted: boolean;
  /** A rejected reference that the time budget cut off before it could fail the check. */
  invalid?: TinfraError | undefined;
}

type Settings = Pick<
  Scenario<never, never, never, never>,
  'budget' | 'limits' | 'signal' | 'cleanupTimeoutMs'
>;

export const openLedger = (check: string, settings: Settings, cleanup: unknown[]): Ledger => ({
  check,
  allowance: allowanceOf(settings.budget, settings.limits),
  signal: settings.signal,
  entries: [],
  failures: [],
  excused: [],
  reasons: new Set(),
  cleanup,
  cleanupLeftMs: cleanupOf(settings.cleanupTimeoutMs),
  deadline: 0n,
  injections: 0,
  spent: false,
  halted: false,
});

const inTime = (ledger: Ledger) =>
  Effect.flatMap(Clock.monotonicTimeNanos, (now) =>
    now < ledger.deadline && !ledger.signal?.aborted ? Effect.void : Effect.never,
  );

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
  Effect.gen(function* () {
    let failed = false;
    let doubted = false;
    const attempts: Observation[] = [];
    const scene: Scene = {
      name: entry.name,
      fail: (failure) => {
        failed = true;
        ledger.failures.push({ ...failure, scenario: entry.name, attempts });
      },
      doubt: (reason) => {
        doubted = true;
        ledger.reasons.add(reason);
      },
      excuse: (answer, fault) => ledger.excused.push({ scenario: entry.name, answer, fault }),
      admit: () => admit(ledger),
      halt: () => {
        ledger.halted = true;
      },
      observe: (observation) => attempts.push(observation),
      inTime: inTime(ledger),
    };
    entry.result = 'interrupted';
    const discovered = yield* Effect.scoped(entry.body(scene));
    // What ends late is no success.
    yield* scene.inTime;
    ledger.entries.push(...discovered);
    if (failed) entry.result = 'failed';
    else if (!ledger.spent) entry.result = doubted ? 'unproven' : 'passed';
  });

/** Why nothing more may start, if that is so. */
function halted(ledger: Ledger, started: number): boolean {
  if (ledger.halted || ledger.spent || ledger.cleanup.length > 0) return true;
  if (started < ledger.allowance.maxScenarios.value) return false;
  ledger.reasons.add(exhausted('maxScenarios', ledger.allowance.maxScenarios));
  return true;
}

/** One scenario at a time. The list grows with what discovery finds. */
const playAll = (ledger: Ledger) =>
  Effect.gen(function* () {
    let started = 0;
    for (const entry of ledger.entries) {
      if (entry.needs && entry.needs.result !== 'passed') continue;
      if (halted(ledger, started)) return;
      yield* inTime(ledger);
      started += 1;
      yield* play(ledger, entry);
    }
  });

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

function summary(ledger: Ledger, { scenarios }: CheckEvidence): string {
  const all = told(ledger.failures);
  const lines = all.slice(0, 8);
  const more = all.length - lines.length;
  if (more > 0) lines.push(`  … and ${more} more`);
  lines.push(...ledger.cleanup.map((error) => `  A fault could not be released: ${brief(error)}`));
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
  const complete = evidence.scenarios.every(({ result }) => result === 'passed');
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
