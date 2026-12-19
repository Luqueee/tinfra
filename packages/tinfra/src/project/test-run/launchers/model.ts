import type { SessionOutputs } from '../../../runtime/environment';
import type { CommandOptions } from '../../config/options';

/** What a launcher hands to the test processes once the resources are up. */
export interface LaunchOptions {
  readonly outputs: SessionOutputs;
  readonly outputRoot: string;
  readonly signal: AbortSignal;
  readonly onOutput?: CommandOptions['onOutput'];
}

/** The files of a run and the resources they need; `close` removes what planning created. */
export interface LaunchPlan {
  readonly needs: readonly string[];
  readonly run: (options: LaunchOptions) => Promise<void>;
  readonly close: () => Promise<void>;
}

/** A test runner `tinfra test` can start; one adapter per runner, registered in `launchers`. */
export interface Launcher {
  /** Fails before any resource starts when the runner cannot run. */
  readonly require?: () => void;
  /** Runs `files`, as given on the command line, without inferring needs. */
  readonly run: (cwd: string, files: readonly string[], options: LaunchOptions) => Promise<void>;
  /** Finds the files and infers the resources they need. */
  readonly plan: (cwd: string, filters: readonly string[]) => Promise<LaunchPlan>;
}
