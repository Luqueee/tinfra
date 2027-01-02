import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { classified } from '../../exit';
import type { ExitCode } from '../../exit';
import { defaultTestTimeoutMs } from '../model';
import { vitestWorker } from './worker';
import type { LaunchOptions, Launcher } from '../model';
import type { Alias, AliasCheck } from '../../../config';

const vitestConfigs = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].map((ext) => `vitest.config.${ext}`);

/**
 * The `vitest.config.*` of the project, so its `include`, timeouts and plugins apply to `tinfra test`.
 * Only that file: a `vite.config.*` belongs to the application and is not read as test configuration.
 */
async function vitestConfig(cwd: string): Promise<string | false> {
  for (const name of vitestConfigs) {
    const file = resolve(cwd, name);
    if ((await stat(file, { throwIfNoEntry: false }))?.isFile()) return file;
  }
  return false;
}

/**
 * The project's own Vitest, which its test files import too. The CLI may run from a package manager's
 * cache, where Vitest is not installed; a project without one uses the Vitest beside this package.
 */
export function vitestRequire(cwd: string): NodeJS.Require {
  const project = createRequire(join(cwd, 'package.json'));
  try {
    project.resolve('vitest/node');
    return project;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'MODULE_NOT_FOUND'))
      throw error;
    return createRequire(import.meta.url);
  }
}

async function runVitest(
  cwd: string,
  filters: readonly string[],
  options: LaunchOptions,
): Promise<void> {
  const { connection, outputRoot, signal } = options;
  signal.throwIfAborted();
  const vitest = pathToFileURL(vitestRequire(cwd).resolve('vitest/node')).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', vitestWorker], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  child.stdout?.on('data', (chunk: Buffer) => options.onOutput?.('stdout', chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => options.onOutput?.('stderr', chunk.toString()));
  const run = randomUUID();
  const promise = waitForVitest(child, signal, run, options.checkAliases);
  child.send({
    run,
    vitest,
    cwd,
    config: await vitestConfig(cwd),
    testTimeout: defaultTestTimeoutMs,
    filters,
    connection,
    outputRoot,
    checkAliases: Boolean(options.checkAliases),
  });
  if (signal.aborted && child.connected) child.send({ cancel: true });
  await promise;
}

/** The worker's one final outcome for this run: what failed, or nothing when the run passed. */
function reportedFailures(message: unknown, run: string): readonly string[] | undefined {
  if (typeof message !== 'object' || message === null || !('tinfraOutcome' in message))
    return undefined;
  if (!('run' in message) || message.run !== run) return undefined;
  const failures: unknown = message.tinfraOutcome;
  if (!Array.isArray(failures)) return undefined;
  return failures.every((failure): failure is string => typeof failure === 'string')
    ? failures
    : undefined;
}

const runFailed = 'Vitest test run failed';

/** Any other text is a copy of an error that Tinfra did not make: without frames, it reads as one. */
function workerError(failure: string): Error {
  const error = new Error(failure);
  if (failure !== runFailed) error.stack = `Error: ${failure}`;
  return error;
}

function outcomeError(failures: readonly string[]): Error | undefined {
  const errors = failures.map(workerError);
  return errors.length > 1
    ? new AggregateError(errors, 'Vitest execution and shutdown failed')
    : errors[0];
}

/** How serious the worker found its failures; without a valid answer, a failed test. */
function reportedExit(message: unknown): ExitCode {
  const exit: unknown =
    typeof message === 'object' && message !== null && 'tinfraExit' in message
      ? message.tinfraExit
      : undefined;
  return exit === 2 || exit === 3 ? exit : 1;
}

/** Why a run that nobody aborted failed, if it did. */
function runError(
  code: number | null,
  failures: readonly string[] | undefined,
  { transport, exit }: { readonly transport: Error | undefined; readonly exit: ExitCode },
): unknown {
  const failure = outcomeError(failures ?? []);
  if (failure) return classified(failure, exit);
  if (transport) return classified(transport, 3);
  if (code !== 0) return classified(new Error(`${runFailed} (exit code ${code})`), 3);
  // Exit code 0 alone proves nothing: project code can exit before any test runs.
  return failures
    ? undefined
    : classified(new Error('Vitest exited before reporting its result'), 3);
}

function isAlias(value: unknown): value is Alias {
  if (typeof value !== 'object' || value === null) return false;
  if (!('name' in value && 'target' in value && 'file' in value)) return false;
  return [value.name, value.target, value.file].every((part) => typeof part === 'string');
}

/** The aliases the worker of this run asks about, if `message` is that question. */
function askedAliases(message: unknown, run: string): readonly Alias[] | undefined {
  if (typeof message !== 'object' || message === null || !('tinfraAliases' in message))
    return undefined;
  if (!('run' in message) || message.run !== run) return undefined;
  const { tinfraAliases } = message;
  return Array.isArray(tinfraAliases) ? tinfraAliases.filter(isAlias) : undefined;
}

/** Lets the worker run its tests only if the aliases of its configuration pass `check`. */
function answerAliases(
  child: ChildProcess,
  message: unknown,
  run: string,
  check: AliasCheck,
): unknown {
  const aliases = askedAliases(message, run);
  if (!aliases) return undefined;
  try {
    check(aliases);
    child.send({ proceed: true });
    return undefined;
  } catch (error) {
    child.send({ proceed: false });
    return classified(error, 2);
  }
}

function waitForVitest(
  child: ChildProcess,
  signal: AbortSignal,
  run: string,
  check: AliasCheck | undefined,
): Promise<void> {
  return new Promise<void>((done, fail) => {
    let failures: readonly string[] | undefined;
    let transport: Error | undefined;
    let exit: ExitCode = 1;
    let refused: unknown;
    const cancel = () => {
      if (child.connected) child.send({ cancel: true });
    };
    signal.addEventListener('abort', cancel, { once: true });
    // Project code shares this channel: anything but the outcome of this run is not ours.
    child.on('message', (message: unknown) => {
      const reported = reportedFailures(message, run);
      if (reported) {
        failures = reported;
        exit = reportedExit(message);
      }
      if (check) refused ??= answerAliases(child, message, run, check);
    });
    child.once('error', (error) => {
      transport = error;
    });
    child.once('close', (code) => {
      signal.removeEventListener('abort', cancel);
      const failure = runError(code, failures, { transport, exit });
      if (signal.aborted) fail(signal.reason);
      else if (refused ?? failure) fail(refused ?? failure);
      else done();
    });
  });
}

/** Vitest through its Node API: it hands the connection over with `provide`. */
export const vitest: Launcher = {
  run: runVitest,
};
