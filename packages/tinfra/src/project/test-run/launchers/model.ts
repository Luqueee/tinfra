import type { CommandOptions } from '../../config/options';

/** What a launcher hands to the test processes once the run accepts requests. */
export interface LaunchOptions {
  /** The connection of the host of the run; a secret. */
  readonly connection: string;
  readonly outputRoot: string;
  readonly signal: AbortSignal;
  readonly onOutput?: CommandOptions['onOutput'];
}

/** A test runner `tinfra test` can start; one adapter per runner, registered in `launchers`. */
export interface Launcher {
  /** Fails before any resource starts when the runner cannot run. */
  readonly require?: () => void;
  /** Runs `files`, as given on the command line. */
  readonly run: (cwd: string, files: readonly string[], options: LaunchOptions) => Promise<void>;
}
