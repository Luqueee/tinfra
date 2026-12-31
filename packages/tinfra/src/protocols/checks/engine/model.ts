import type { Limit } from '../budget';
import type { Budget, CheckContext } from '../context';
import type { TransportError } from '../outcome';

export interface Prepare<Input> extends CheckContext {
  readonly input: Input;
}

export interface WithData<Data> extends CheckContext {
  readonly data: Data;
}

export interface Scenario<Input, Data, Result, State> {
  /** Each case runs on its own, with its own id. */
  readonly cases: Readonly<Record<string, Input>>;
  /** Creates the data of one scenario, before anything is injected. */
  readonly given: (context: Prepare<Input>) => Data | Promise<Data>;
  readonly run: (context: WithData<NoInfer<Data>>) => Result | Promise<Result>;
  /** Observes what the calls left. */
  readonly read: (context: WithData<NoInfer<Data>>) => State | Promise<State>;
  readonly budget?: Budget;
  /** What the project and the bindings that faults act on cap. */
  readonly limits?: readonly Limit[];
  readonly signal?: AbortSignal;
  /** How long all releases of the check may take. */
  readonly cleanupTimeoutMs?: number;
}

export type Repetitions<Result> =
  | { readonly mode: 'single'; readonly results: readonly [Result] }
  | { readonly mode: 'sequential' | 'concurrent'; readonly results: readonly [Result, Result] };

/** One submission as `retryOnce` and `verify` see it. Without a response there is no result. */
export type Attempt<Result, State> = { readonly state: State; readonly durationMs: number } & (
  | { readonly kind: 'response'; readonly result: Result }
  | { readonly kind: 'transport'; readonly error: TransportError }
);

export type History<Result, State> =
  | readonly [Attempt<Result, State>]
  | readonly [Attempt<Result, State>, Attempt<Result, State>];
