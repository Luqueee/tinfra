import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { basename, delimiter, join } from 'node:path';
import { readPlan } from '../plan';
import { discover, writeLoader } from './files';
import type { LaunchOptions, Launcher } from './model';

/** Thrown before any resource starts when the runner's executable is not on the `PATH`. */
export class RunnerNotInstalledError extends Error {
  constructor(runner: string, bin: string) {
    const tool = bin === 'bun' ? 'Bun' : 'Node';
    super(
      `${tool} is required to run tests with --runner=${runner}, but no \`${bin}\` executable is on the PATH. Install ${tool} or use --runner=vitest.`,
    );
    this.name = 'RunnerNotInstalledError';
  }
}

function onPath(bin: string): string | undefined {
  const exe = process.platform === 'win32' ? `${bin}.exe` : bin;
  for (const dir of (process.env['PATH'] ?? '').split(delimiter)) {
    // `bun run` can put a `node` that is Bun itself on the PATH, in a `bun-node-*` directory.
    if (bin === 'node' && basename(dir).startsWith('bun-node-')) continue;
    const path = join(dir || '.', exe);
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch {
      // Not in this directory.
    }
  }
  return undefined;
}

/** A test runner that runs as a child process over test files and reads `TINFRA_OUTPUTS`. */
export interface ProcessSpec {
  /** The `--runner` value. */
  readonly name: string;
  /** What the failure message calls the command. */
  readonly label: string;
  readonly command: string;
  readonly args: (files: readonly string[], preload?: string) => readonly string[];
  /** Files it discovers when none are given, as globs. */
  readonly patterns: readonly string[];
  /** Whether the runner treats a file argument that names nothing as part of a path. */
  readonly substringFilters?: boolean;
  /** Module that applies the inferred needs to the sources, when the runner loads it. */
  readonly loader?: string;
  /** Executable that must be on the `PATH` before the resources start; replaces `command`. */
  readonly bin?: string;
}

function runChild(
  spec: ProcessSpec,
  cwd: string,
  args: readonly string[],
  options: LaunchOptions,
): Promise<void> {
  const { outputs, signal, outputRoot, onOutput } = options;
  return new Promise((done, fail) => {
    const child = spawn((spec.bin && onPath(spec.bin)) || spec.command, [...args], {
      cwd,
      signal,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        TINFRA_OUTPUTS: JSON.stringify(outputs),
        TINFRA_OUTPUT_ROOT: outputRoot,
        TINFRA_OUTPUT_PROJECT: cwd,
      },
    });
    child.stdout.on('data', (chunk: Buffer) => onOutput?.('stdout', chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => onOutput?.('stderr', chunk.toString()));
    let error: Error | undefined;
    child.once('error', (cause) => {
      error = cause;
    });
    child.once('close', (code) =>
      error
        ? fail(error)
        : code === 0
          ? done()
          : fail(new Error(`${spec.label} failed with exit code ${code}`)),
    );
  });
}

/** The launcher of a runner that starts a child process over the test files. */
export function processLauncher(spec: ProcessSpec): Launcher {
  const { bin } = spec;
  return {
    ...(bin
      ? {
          require: () => {
            if (!onPath(bin)) throw new RunnerNotInstalledError(spec.name, bin);
          },
        }
      : {}),
    run: (cwd, files, options) => runChild(spec, cwd, spec.args(files), options),
    plan: async (cwd, filters) => {
      const files = await discover(cwd, filters, spec.patterns, spec.substringFilters);
      const { needs, changes } = await readPlan(files);
      const loaded =
        spec.loader && changes.size > 0 ? await writeLoader(spec.loader, changes) : undefined;
      return {
        needs,
        run: (options) => runChild(spec, cwd, spec.args(files, loaded?.preload), options),
        close: loaded?.close ?? (() => Promise.resolve()),
      };
    },
  };
}
