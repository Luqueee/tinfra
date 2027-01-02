import { Clock, Effect } from 'effect';
import type { Scope } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import { signalLimits } from '../../../runtime/resources';
import { allowanceOf, cleanupOf, exhausted } from '../budget';
import type { Limit } from '../budget';
import type { Allowance } from '../budget';
import type { Excuse, Observation, ScenarioResult } from '../errors';
import type { Fault } from '../fault';
import type { AnyScenario } from './model';

type LedgerSettings = Pick<AnyScenario, 'budget' | 'limits' | 'signal' | 'cleanupTimeoutMs'> & {
  readonly faults?: Fault | undefined;
  readonly vary?: { readonly count: number } | undefined;
};

/** The limits of the project of the test whose signal this is. */
function carriedBy(signal: AbortSignal | undefined): readonly Limit[] {
  const project = signal && signalLimits(signal);
  return project ? [{ source: 'limits of the project', budget: project }] : [];
}

const generates = ({ vary }: LedgerSettings) => (vary?.count ?? 0) > 0;

/** What the check may spend, once the declarations behind its faults allow it at all. */
function granted(settings: LedgerSettings): Allowance {
  const { budget, limits = [], signal, faults } = settings;
  const declared = faults?.declared;
  const generated = declared?.borrowed && generates(settings);
  const refusal = generated
    ? '`vary` sends generated input, which nothing allows on a borrowed target.'
    : declared?.refusal;
  if (refusal) throw new TinfraError('scenario_failed', refusal);
  return allowanceOf(budget, [...carriedBy(signal), ...limits, ...(declared?.limits ?? [])]);
}

export interface Failure {
  readonly stage: 'run' | 'read' | 'verify' | 'compare';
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
  /** The application refused the input that was tried, which is not a violation. */
  refuse(): void;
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
  /** Leaves the entry out, for a reason that it records itself. */
  readonly skip?: () => boolean;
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
  /** Taken one at a time, once `entries` are played: what depends on how they went. */
  later: Iterator<Entry>;
  /** How many scenarios have started. */
  started: number;
  /** Of the small changes, when there are any. */
  seed?: number;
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

export const openLedger = (
  check: string,
  settings: LedgerSettings,
  cleanup: unknown[],
): Ledger => ({
  check,
  allowance: granted(settings),
  signal: settings.signal,
  entries: [],
  later: [].values(),
  started: 0,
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

function verdictOf(doubted: boolean, refused: boolean): ScenarioResult {
  if (doubted) return 'unproven';
  return refused ? 'refused' : 'passed';
}

const play = (ledger: Ledger, entry: Entry) =>
  Effect.gen(function* () {
    let failed = false;
    let doubted = false;
    let refused = false;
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
      refuse: () => {
        refused = true;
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
    else if (!ledger.spent) entry.result = verdictOf(doubted, refused);
  });

/** Why nothing more may start, if that is so. */
function halted(ledger: Ledger): boolean {
  if (ledger.halted || ledger.spent || ledger.cleanup.length > 0) return true;
  if (ledger.started < ledger.allowance.maxScenarios.value) return false;
  ledger.reasons.add(exhausted('maxScenarios', ledger.allowance.maxScenarios));
  return true;
}

/** The entries, which grow with what discovery finds, and then the later ones. */
function* queue(ledger: Ledger): Generator<Entry> {
  const { entries } = ledger;
  for (let at = 0; ; at += 1) {
    if (at === entries.length) {
      const next = ledger.later.next();
      if (next.done) return;
      entries.push(next.value);
    }
    yield* entries.slice(at, at + 1);
  }
}

/** One scenario at a time. */
export const playAll = (ledger: Ledger) =>
  Effect.gen(function* () {
    for (const entry of queue(ledger)) {
      if (entry.needs && entry.needs.result !== 'passed') continue;
      if (halted(ledger)) return;
      if (entry.skip?.()) continue;
      yield* inTime(ledger);
      ledger.started += 1;
      yield* play(ledger, entry);
    }
  });
