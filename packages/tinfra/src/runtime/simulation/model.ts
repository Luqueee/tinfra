export interface OperationId {
  readonly actor: string;
  readonly operation: string;
  readonly occurrence: number;
}

export interface ActorContext {
  readonly signal: AbortSignal;
  readonly step: <T>(
    operation: string,
    execute: (signal: AbortSignal) => T | PromiseLike<T>,
  ) => Promise<T>;
  readonly checkpoint: (name: string) => Promise<void>;
}
export type Actor = (context: ActorContext) => unknown;

export interface Scenario<State> {
  setup(): State | PromiseLike<State>;
  actors(state: State): Readonly<Record<string, Actor>>;
  check(state: State): unknown;
}

export interface Decision {
  readonly enabled: readonly OperationId[];
  readonly selected: OperationId;
  readonly outcome: 'completed' | 'failed' | 'pending';
}
export interface Expected {
  readonly selected: OperationId;
  readonly enabled?: readonly OperationId[];
}
export interface RunLimits {
  readonly maxSteps: number;
  readonly stallTimeoutMs: number;
  readonly signal?: AbortSignal;
}

export type Ending =
  | { readonly status: 'completed' | 'step_limit' | 'cancelled' }
  | { readonly status: 'setup_failed' | 'check_failed'; readonly error: unknown }
  | { readonly status: 'actor_failed'; readonly actor: string; readonly error: unknown }
  | { readonly status: 'invalid_step'; readonly actor: string; readonly operation: string }
  | {
      readonly status: 'diverged';
      readonly expected: Expected;
      readonly enabled: readonly OperationId[];
    }
  | {
      readonly status: 'stalled';
      readonly phase: 'setup' | 'actor' | 'operation' | 'check';
      readonly actor?: string;
    };
export type RunResult = Ending & {
  readonly journal: readonly Decision[];
  readonly unfinished: readonly string[];
};

export type Exploration =
  | { readonly status: 'exhausted' | 'run_limit' | 'cancelled'; readonly runs: number }
  | { readonly status: 'failed'; readonly runs: number; readonly failure: RunResult };
