import type { Facts, Start } from '../../inspect';

/** One of the answers an {@link AddQuestion} accepts. */
export interface AddChoice {
  readonly value: string;
  readonly label: string;
}

/** A choice the facts of the project leave open, or the approval of a write. */
export interface AddQuestion {
  readonly kind:
    | 'dockerfile'
    | 'container-port'
    | 'process-port'
    | 'use-port'
    | 'env-template'
    | 'write';
  readonly message: string;
  readonly choices: readonly AddChoice[];
  /** Always the value of one of `choices`. */
  readonly default: string;
}

/** How Tinfra's port reaches the program, or why it does not. */
export type AddPort =
  | { readonly kind: 'env'; readonly name: string }
  | { readonly kind: 'container'; readonly port: number }
  | { readonly kind: 'none'; readonly why: string };

/** How the project is to be declared. */
export interface AddDecision {
  readonly chosen: 'process' | 'container' | 'none';
  readonly start?: Start;
  /** Every other way to start it that was found, Compose included. */
  readonly alternatives: readonly Start[];
  readonly port: AddPort;
  /** `low` is reported but not written with `yes`. */
  readonly confidence: 'high' | 'medium' | 'low';
  readonly why: string;
}

/** Progress of {@link addProject}, in the order it happens. */
export type AddEvent =
  | { readonly type: 'inspecting' }
  | { readonly type: 'project'; readonly name: string; readonly facts: Facts }
  | { readonly type: 'start'; readonly start: Start; readonly alternatives: readonly Start[] }
  | {
      readonly type: 'decision';
      readonly name: string;
      readonly facts: Facts;
      readonly decision: AddDecision;
    }
  | { readonly type: 'refused'; readonly reason: string }
  | { readonly type: 'template-skipped'; readonly names: readonly string[] }
  | {
      readonly type: 'files';
      /** Names `.env.example` would gain; absent when it is not written. */
      readonly template?: readonly string[];
      /** Required names no `.env` provides. */
      readonly withoutEnv: readonly string[];
    }
  | { readonly type: 'writing' }
  | { readonly type: 'renamed'; readonly requested: string; readonly name: string }
  | { readonly type: 'manual'; readonly file: string; readonly text: string }
  | { readonly type: 'declared'; readonly name: string; readonly file: string }
  | { readonly type: 'template-written'; readonly created: boolean };

/** Options of {@link addProject}. */
export interface AddOptions {
  /** The project that holds `tinfra.config.ts`; defaults to the working directory. */
  readonly cwd?: string;
  /** The project to add, relative to `cwd`; `.` for a repository that holds one project. */
  readonly path: string;
  /** Do not ask: declare what is recognized with high or medium confidence. */
  readonly yes?: boolean;
  /** Start it as a local `process` or as a `container`, instead of by what the project declares most. */
  readonly run?: 'local' | 'container';
  /** Answers a question with the `value` of one of its choices. */
  readonly ask?: (question: AddQuestion) => Promise<string>;
  readonly onEvent?: (event: AddEvent) => void;
  readonly signal?: AbortSignal;
}

/** What {@link addProject} did. */
export interface AddResult {
  /** The binding name: the folder name, with a suffix when it was taken. */
  readonly name: string;
  readonly chosen: 'process' | 'container' | 'none';
  /** Ways to start it that were not chosen. */
  readonly alternatives: readonly string[];
  /** Whether `tinfra.config.ts` was changed. */
  readonly wrote: boolean;
  /** Why nothing was written. */
  readonly reason?: string;
  /** The lines to add by hand when the configuration cannot be extended. */
  readonly text?: string;
}
