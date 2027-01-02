import type { AssertionResult } from '../../assertion/eventually';
import type { Fault } from '../../fault';
import type { Ledger, Scene } from '../campaign';
import type { AnyScenario, Attempt, History, Observed, Scenario, Staged } from '../model';

export type ResilienceVerify<Result, State = never, Seen = never> = {
  readonly attempts: History<Result, State>;
  /** The final result. */
  readonly result: Result;
  /** What the first injection saw. Absent in the control. */
  readonly fault?: Seen;
} & Observed<State>;

/** Small changes of each case, tried after the faults. */
export interface Vary {
  /** How many changes of each case at most. */
  readonly count: number;
  /** The same seed and input give the same changes. */
  readonly seed: number;
}

export interface ResilienceScenario<Input, Data, Result, State, Seen> extends Scenario<
  Input,
  Data,
  Result,
  State
> {
  readonly faults: Fault<Seen>;
  /**
   * A conditional retry, asked once after the first attempt: only `true` sends the same intent
   * again. Declaring it also demands that the last attempt under each fault is accepted, also when
   * nothing was sent again. `attempts.length` in `verify` tells whether the retry happened.
   */
  readonly retryOnce?: (attempt: Attempt<NoInfer<Result>, NoInfer<State>>) => boolean;
  readonly vary?: Vary;
  /**
   * What must hold: `true` or nothing passes and `false` fails, also through a promise. A block
   * without `return` passes, so enable the lint rule `no-unused-expressions` as an error.
   */
  readonly verify: (
    context: ResilienceVerify<NoInfer<Result>, NoInfer<State>, NoInfer<Seen>>,
  ) => AssertionResult;
}

export interface AnyResilience extends AnyScenario {
  readonly faults: Fault;
  retryOnce?(attempt: Attempt<unknown, unknown>): boolean;
  readonly vary?: Vary;
  verify(context: ResilienceVerify<unknown, unknown, unknown>): AssertionResult;
}

export type Playing = AnyResilience & Staged;

export interface Plays {
  readonly scenario: Playing;
  readonly ledger: Ledger;
  /** The calls and ways that a planned fault breaks already. */
  readonly tried: Set<string>;
}

/** One scenario of one input. */
export interface Play {
  readonly input: unknown;
  readonly scene: Scene;
}
