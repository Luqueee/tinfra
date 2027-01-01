import type { CommandOptions } from '../../config/options';
import type { AliasCheck } from '../../config';

/**
 * The test limit of a run of `tinfra test` when the project sets none: a test also pays for the
 * containers it is the first to ask for, which the limit of a runner does not expect.
 */
export const defaultTestTimeoutMs = 60_000;

/** What a launcher hands to the test processes once the run accepts requests. */
export interface LaunchOptions {
  /** The connection of the host of the run; a secret. */
  readonly connection: string;
  readonly outputRoot: string;
  readonly signal: AbortSignal;
  /**
   * Set when this run overrides the output folder. A runner with aliases of its own hands them over
   * before its first test.
   */
  readonly checkAliases?: AliasCheck | undefined;
  readonly onOutput?: CommandOptions['onOutput'];
}

/** A test runner `tinfra test` can start; one adapter per runner, registered in `launchers`. */
export interface Launcher {
  /** Fails before any resource starts when the runner cannot run. */
  readonly require?: () => void;
  /** Runs `files`, as given on the command line. */
  readonly run: (cwd: string, files: readonly string[], options: LaunchOptions) => Promise<void>;
}
