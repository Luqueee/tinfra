import type { Limit } from '../budget';
import type { Budget, CheckContext } from '../context';
import type { TransportError } from '../outcome/model';

export interface Prepare<Input> extends CheckContext {
  readonly input: Input;
}

export interface WithData<Data> extends CheckContext {
  readonly data: Data;
}

/** `state` is there only when the scenario has a `read`. */
export type Observed<State> = [State] extends [never] ? unknown : { readonly state: State };

export interface Scenario<Input, Data, Result, State> {
  /** One input. Without `given` it is the `data` of the scenario. */
  readonly input?: Input;
  /** Named inputs, instead of `input`. Each runs on its own, with its own id. */
  readonly cases?: Readonly<Record<string, Input>>;
  /** Creates the data of one scenario, before anything is injected. */
  readonly given?: (context: Prepare<Input>) => Data | Promise<Data>;
  readonly run: (context: WithData<NoInfer<Data>>) => Result | Promise<Result>;
  /** Observes what the calls left. */
  readonly read?: (context: WithData<NoInfer<Data>>) => State | Promise<State>;
  readonly budget?: Budget;
  /** Cancels the check. The one of a Tinfra test also carries the `limits` of its project. */
  readonly signal?: AbortSignal;
}

/** What Tinfra itself sets on a check, which the public `check` does not offer. */
export interface Settings {
  /** What the project and the bindings that faults act on cap. */
  readonly limits?: readonly Limit[];
  /** How long all releases of the check may take. */
  readonly cleanupTimeoutMs?: number;
}

/** A scenario of any types, as the engine takes it. Methods, so that a typed one is one of them. */
export interface AnyScenario extends Settings {
  readonly input?: unknown;
  readonly cases?: Readonly<Record<string, unknown>>;
  given?(context: Prepare<unknown>): unknown;
  run(context: WithData<unknown>): unknown;
  read?(context: WithData<unknown>): unknown;
  readonly budget?: Budget;
  readonly signal?: AbortSignal;
}

/** A scenario with every part that may be left out filled in. */
export interface Staged extends AnyScenario {
  readonly cases: Readonly<Record<string, unknown>>;
  given(context: Prepare<unknown>): unknown;
  read(context: WithData<unknown>): unknown;
}

export type Repetitions<Result> =
  | { readonly mode: 'single'; readonly results: readonly [Result] }
  | { readonly mode: 'sequential' | 'concurrent'; readonly results: readonly [Result, Result] };

/** One submission as `retryOnce` and `verify` see it. Without a response there is no result. */
export type Attempt<Result, State = never> = { readonly durationMs: number } & Observed<State> &
  (
    | { readonly kind: 'response'; readonly result: Result }
    | { readonly kind: 'transport'; readonly error: TransportError }
  );

export type History<Result, State = never> =
  | readonly [Attempt<Result, State>]
  | readonly [Attempt<Result, State>, Attempt<Result, State>];
