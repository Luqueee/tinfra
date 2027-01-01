import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { basename, delimiter, join } from 'node:path';
import { withCleanup } from '../cleanup';
import { discover, writePreload } from './files';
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

/** A test runner that runs as a child process over test files and reads `TINFRA_CONNECTION`. */
export interface ProcessSpec {
  /** The `--runner` value. */
  readonly name: string;
  /** What the failure message calls the command. */
  readonly label: string;
  readonly command: string;
  readonly args: (files: readonly string[], preloads: readonly string[]) => readonly string[];
  /** Files it discovers when none are given, as globs. */
  readonly patterns: readonly string[];
  /** Whether the runner treats a file argument that names nothing as part of a path. */
  readonly substringFilters?: boolean;
  /**
   * Hands the connection over in a preload that each test file runs, not in the environment of the
   * runner: Bun gives that environment to what a test starts, also after the variable is deleted.
   */
  readonly preloadsConnection?: boolean;
  /** Executable that must be on the `PATH` before the resources start; replaces `command`. */
  readonly bin?: string;
}

function spawnRunner(
  spec: ProcessSpec,
  cwd: string,
  args: readonly string[],
  options: LaunchOptions,
): Promise<void> {
  const { connection, signal, outputRoot, onOutput } = options;
  return new Promise((done, fail) => {
    const child = spawn((spec.bin && onPath(spec.bin)) || spec.command, [...args], {
      cwd,
      signal,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        TINFRA_CONNECTION: spec.preloadsConnection ? undefined : connection,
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

async function runChild(
  spec: ProcessSpec,
  { cwd, files }: { readonly cwd: string; readonly files: readonly string[] },
  options: LaunchOptions,
): Promise<void> {
  const value = JSON.stringify(options.connection);
  const handed = spec.preloadsConnection
    ? await writePreload(`globalThis[Symbol.for('tinfra.connection')] = ${value};\n`)
    : undefined;
  await withCleanup(
    () => spawnRunner(spec, cwd, spec.args(files, handed ? [handed.preload] : []), options),
    async () => handed?.close(),
  );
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
    run: async (cwd, filters, options) => {
      const files = await discover(cwd, filters, spec.patterns, spec.substringFilters);
      // Without files the runner would search on its own, by other rules.
      if (files.length === 0) throw new Error('No test files found');
      await runChild(spec, { cwd, files }, options);
    },
  };
}
