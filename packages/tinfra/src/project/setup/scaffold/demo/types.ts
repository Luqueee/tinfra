export type DemoManager = 'npm' | 'pnpm' | 'bun';

/** Options of {@link createDemo}. */
export interface DemoOptions {
  /** The directory `tinfra-demo` is created in; defaults to the working directory. */
  readonly cwd?: string;
  /** The package manager that installs the demo; defaults to `npm`. */
  readonly manager?: DemoManager;
  /** The argv prefix that runs the manager; defaults to its name. */
  readonly command?: readonly [string, ...string[]];
  readonly signal?: AbortSignal;
  /** Receives the manager's output; without it the output is discarded. */
  readonly onOutput?: (stream: 'stdout' | 'stderr', chunk: string) => void;
}

/** What {@link createDemo} created. */
export interface DemoResult {
  readonly cwd: string;
  readonly manager: DemoManager;
}
