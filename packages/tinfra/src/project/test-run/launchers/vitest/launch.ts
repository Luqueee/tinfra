import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defaultTestTimeoutMs } from '../model';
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

function outcomeError(failures: readonly string[]): Error | undefined {
  const errors = failures.map((failure) => new Error(failure));
  return errors.length > 1
    ? new AggregateError(errors, 'Vitest execution and shutdown failed')
    : errors[0];
}

/** Why a run that nobody aborted failed, if it did. */
function runError(
  code: number | null,
  failures: readonly string[] | undefined,
  transport: Error | undefined,
): Error | undefined {
  const failure = outcomeError(failures ?? []) ?? transport;
  if (failure) return failure;
  if (code !== 0) return new Error(`Vitest test run failed (exit code ${code})`);
  // Exit code 0 alone proves nothing: project code can exit before any test runs.
  return failures ? undefined : new Error('Vitest exited before reporting its result');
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
    return error;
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
    let refused: unknown;
    const cancel = () => {
      if (child.connected) child.send({ cancel: true });
    };
    signal.addEventListener('abort', cancel, { once: true });
    // Project code shares this channel: anything but the outcome of this run is not ours.
    child.on('message', (message: unknown) => {
      failures = reportedFailures(message, run) ?? failures;
      if (check) refused ??= answerAliases(child, message, run, check);
    });
    child.once('error', (error) => {
      transport = error;
    });
    child.once('close', (code) => {
      signal.removeEventListener('abort', cancel);
      const failure = runError(code, failures, transport);
      if (signal.aborted) fail(signal.reason);
      else if (refused ?? failure) fail(refused ?? failure);
      else done();
    });
  });
}

// Vitest changes process.exitCode on failed runs; isolate it from programmatic callers.
const vitestWorker = `
let runner;
let cancellation;
let cancelled = false;
let answer;
// Every Vite server of the run: the root one, and one per project of \`test.projects\`.
const aliasesOf = (runner) => [runner.vite, ...runner.projects.map((project) => project.vite)]
  .flatMap(({ config }) => config.resolve.alias.map(({ find, replacement }) => (
    { name: String(find), target: replacement, file: config.configFile || config.root + '/vite' })));
// Sets the limit only where the project set none. It cannot reach the projects of \`test.projects\`,
// so a config that has them keeps the limit of Vitest.
const defaultTimeout = (testTimeout) => ({
  name: 'tinfra:test-timeout',
  config: {
    order: 'post',
    handler(config) {
      if (!config.test?.projects) (config.test ??= {}).testTimeout ??= testTimeout;
    },
  },
});
function describe(error) {
  try {
    const text = error ? String(error.message ?? error) : 'Vitest threw ' + (error === '' ? "''" : String(error));
    if (Buffer.byteLength(text) <= 65536) return text;
    const suffix = ' (truncated)';
    // Fills the bytes that are left without splitting a character.
    const { read } = new TextEncoder().encodeInto(text, new Uint8Array(65536 - suffix.length));
    return text.slice(0, read) + suffix;
  } catch {
    return 'Vitest threw a value that cannot be shown';
  }
}
process.on('message', async (message) => {
  if (message.cancel) {
    cancelled = true;
    answer?.(false);
    if (runner) {
      cancellation ??= runner.cancelCurrentRun('keyboard-input');
      void cancellation.catch(() => {});
    }
    return;
  }
  if ('proceed' in message) return answer?.(message.proceed);
  // An array, because a thrown value can be falsy.
  const failures = [];
  try {
    const { createVitest } = await import(message.vitest);
    runner = await createVitest('test', {
      root: message.cwd, run: true, config: message.config,
      provide: { tinfraConnection: message.connection },
      env: { TINFRA_OUTPUT_ROOT: message.outputRoot, TINFRA_OUTPUT_PROJECT: message.cwd },
    }, { plugins: [defaultTimeout(message.testTimeout)] });
    const proceed = !message.checkAliases || await new Promise((done) => {
      answer = done;
      process.send({ run: message.run, tinfraAliases: aliasesOf(runner) });
    });
    if (proceed && !cancelled) {
      const result = await runner.start(message.filters);
      if (result.unhandledErrors.length || result.testModules.some((module) => module.state() === 'failed'))
        throw new Error('Vitest test run failed');
    }
  } catch (error) {
    failures.push(error);
  }
  for (const cleanup of [() => cancellation, () => runner?.close()]) {
    try {
      await cleanup();
    } catch (error) {
      failures.push(error);
    }
  }
  // Disconnecting before the message is delivered loses a large one.
  process.send?.({ run: message.run, tinfraOutcome: failures.map(describe) }, () => {
    if (process.connected) process.disconnect();
  });
});
`;

/** Vitest through its Node API: it hands the connection over with `provide`. */
export const vitest: Launcher = {
  run: runVitest,
};
