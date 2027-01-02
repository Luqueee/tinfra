import type { CheckReport } from '../errors';
import { eventually } from '../assertion/eventually';
import type { EventuallyOptions, AssertionResult } from '../assertion/eventually';
import { sweep } from '../assertion/sweep';
import type { Step } from '../assertion/sweep';
import { idempotency } from '../engine/idempotency';
import type { IdempotencyScenario } from '../engine/idempotency';
import { resilience } from '../engine/resilience/check';
import type { ResilienceScenario } from '../engine/resilience/types';
import { concurrency } from '../pairs/concurrency';
import type { ConcurrencyScenario } from '../pairs/model';

/** The type of `check`. */
export interface Checks {
  /**
   * One submission, two in a row and two at once of the same intent, each on fresh data. `verify`
   * says what must hold. Every call of `run` must send the same write.
   *
   * @example
   * await check.idempotency({ given, run, read, verify: ({ state }) => state.orders === 1 });
   */
  readonly idempotency: <
    Input = undefined,
    Data = Input,
    Result = unknown,
    State = never,
    Seen = never,
  >(
    scenario: IdempotencyScenario<Input, Data, Result, State, Seen>,
  ) => Promise<CheckReport>;
  /**
   * A healthy run of each case and then the same case under each fault. `retryOnce` says when the
   * client sends the same intent again, and then the client must end with an accepted answer.
   *
   * @example
   * await check.resilience({ faults: http.faults(net), given, run, verify });
   */
  readonly resilience: <
    Input = undefined,
    Data = Input,
    Result = unknown,
    State = never,
    Seen = never,
  >(
    scenario: ResilienceScenario<Input, Data, Result, State, Seen>,
  ) => Promise<CheckReport>;
  /**
   * Two operations: one after the other in both orders, twice each, and then at once. Every run has
   * a new `id`. `given` creates the data of a run: make it fresh there, because without `given` the
   * runs share `input`. It fails when a pair leaves what neither order leaves, when `verify` does
   * not hold or when an operation crashes.
   *
   * @example
   * await check.concurrency({
   *   given: () => createTeam(['ana', 'bo']),
   *   run: { ana: ({ data }) => leave(data, 'ana'), bo: ({ data }) => leave(data, 'bo') },
   *   read: ({ data }) => members(data),
   *   verify: ({ state }) => state.length > 0,
   * });
   */
  readonly concurrency: <
    Input = undefined,
    Data = Input,
    Returns = Record<string, unknown>,
    State = unknown,
  >(
    scenario: ConcurrencyScenario<Input, Data, Returns, State>,
  ) => Promise<CheckReport>;
  /**
   * Repeats `assertion` until it holds or the deadline passes. It fails by throwing or by returning
   * `false`.
   *
   * @example
   * await check.eventually(async () => (await count()) === 1, { timeoutMs: 5000 });
   */
  readonly eventually: (
    assertion: () => AssertionResult,
    options: EventuallyOptions,
  ) => Promise<void>;
  /**
   * Runs every step, also after one failed, and rejects at the end naming each failed step. A step
   * fails by throwing or by returning anything but `true` or nothing.
   *
   * @example
   * await check.sweep(async (step) => { await step('login', async () => {}); });
   */
  readonly sweep: (body: (step: Step) => unknown) => Promise<CheckReport>;
}

/**
 * The behaviour checks. Those that return a report reject with `CheckError` unless everything they
 * planned passed; one whose scenarios cannot be judged, as when its settings or its healthy run are
 * invalid, rejects with a `TinfraError` coded `scenario_failed`. `eventually` returns no report: it
 * rejects with a `TinfraError` coded `expectation_failed` when its assertion does not hold in time.
 */
export const check: Checks = { idempotency, resilience, concurrency, eventually, sweep };
