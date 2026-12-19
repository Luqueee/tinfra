import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { SessionOutputs } from '../../runtime/environment';
import { readPlan } from './process-plan';

export function withCleanup<T>(
  run: () => Promise<T>,
  cleanup: (failed: boolean) => Promise<void>,
): Promise<T> {
  return run().then(
    async (result) => {
      await cleanup(false);
      return result;
    },
    async (error: unknown) => {
      await cleanup(true).catch((cleanupError: unknown) => {
        throw new AggregateError([error, cleanupError], 'Execution and cleanup failed');
      });
      throw error;
    },
  );
}

const vitestConfigs = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].map((ext) => `vitest.config.${ext}`);

/**
 * The `vitest.config.*` of the project, so its `include`, timeouts and plugins apply to `tinfra test`.
 * Only that file: a `vite.config.*` belongs to the application and is not read as test configuration.
 */
export async function vitestConfig(cwd: string): Promise<string | false> {
  for (const name of vitestConfigs) {
    const file = resolve(cwd, name);
    if ((await stat(file, { throwIfNoEntry: false }))?.isFile()) return file;
  }
  return false;
}

export async function planVitest(cwd: string, filters: readonly string[]) {
  // Vitest is an optional peer, needed only when this runner is selected.
  const { createVitest } = await import('vitest/node');
  const runner = await createVitest('test', {
    root: cwd,
    run: true,
    config: await vitestConfig(cwd),
  });
  const files = await withCleanup(
    () => runner.globTestSpecifications([...filters]),
    () => runner.close(),
  );
  const { needs, changes } = await readPlan([...new Set(files.map((spec) => spec.moduleId))]);
  return {
    needs,
    run: (
      outputs: SessionOutputs,
      outputRoot: string,
      signal: AbortSignal,
      onOutput?: (stream: 'stdout' | 'stderr', chunk: string) => void,
    ) =>
      runVitest(cwd, filters, {
        outputs,
        outputRoot,
        signal,
        changes,
        ...(onOutput ? { onOutput } : {}),
      }),
  };
}

export async function runVitest(
  cwd: string,
  filters: readonly string[],
  options: {
    readonly outputs: SessionOutputs;
    readonly outputRoot: string;
    readonly signal: AbortSignal;
    readonly changes?: ReadonlyMap<string, string>;
    readonly onOutput?: (stream: 'stdout' | 'stderr', chunk: string) => void;
  },
): Promise<void> {
  const { outputs, outputRoot, signal, changes } = options;
  signal.throwIfAborted();
  const vitest = import.meta.resolve('vitest/node');
  const child = spawn(process.execPath, ['--input-type=module', '-e', vitestWorker], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  child.stdout?.on('data', (chunk: Buffer) => options.onOutput?.('stdout', chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => options.onOutput?.('stderr', chunk.toString()));
  const promise = waitForVitest(child, signal);
  child.send({
    vitest,
    cwd,
    config: await vitestConfig(cwd),
    filters,
    outputs,
    outputRoot,
    changes: changes ? [...changes] : undefined,
  });
  if (signal.aborted && child.connected) child.send({ cancel: true });
  await promise;
}

function waitForVitest(child: ChildProcess, signal: AbortSignal): Promise<void> {
  return new Promise<void>((done, fail) => {
    let failure: Error | undefined;
    const cancel = () => {
      if (child.connected) child.send({ cancel: true });
    };
    signal.addEventListener('abort', cancel, { once: true });
    child.on('message', (message: unknown) => {
      if (typeof message === 'object' && message !== null && 'error' in message)
        failure = new Error(String(message.error));
    });
    child.once('error', (error) => {
      failure = error;
    });
    child.once('close', (code) => {
      signal.removeEventListener('abort', cancel);
      if (signal.aborted) fail(signal.reason);
      else if (failure) fail(failure);
      else if (code !== 0) fail(new Error(`Vitest test run failed (exit code ${code})`));
      else done();
    });
  });
}

// Vitest changes process.exitCode on failed runs; isolate it from programmatic callers.
const vitestWorker = `
let runner;
let cancellation;
let cancelled = false;
process.on('message', async (message) => {
  if (message.cancel) {
    cancelled = true;
    if (runner) {
      cancellation ??= runner.cancelCurrentRun('keyboard-input');
      void cancellation.catch(() => {});
    }
    return;
  }
  let failure;
  try {
    const { createVitest } = await import(message.vitest);
    const changes = message.changes ? new Map(message.changes) : undefined;
    runner = await createVitest('test', {
      root: message.cwd, run: true, config: message.config,
      provide: { tinfraOutputs: message.outputs },
      env: { TINFRA_OUTPUT_ROOT: message.outputRoot, TINFRA_OUTPUT_PROJECT: message.cwd },
    }, changes ? { plugins: [{
      name: 'tinfra:infer-needs', enforce: 'pre',
      transform: (_source, id) => changes.get(id),
    }] } : undefined);
    if (!cancelled) {
      const result = await runner.start(message.filters);
      if (result.unhandledErrors.length || result.testModules.some((module) => module.state() === 'failed'))
        throw new Error('Vitest test run failed');
    }
  } catch (error) {
    failure = error;
  }
  for (const cleanup of [() => cancellation, () => runner?.close()]) {
    try {
      await cleanup();
    } catch (error) {
      failure = failure ? new AggregateError([failure, error], 'Vitest execution and shutdown failed') : error;
    }
  }
  if (failure) process.send?.({ error: failure.message ?? String(failure) });
  process.disconnect?.();
});
`;
