import { spawn } from 'node:child_process';
import type {
  Bindings,
  Tinfra,
  SessionOutputs,
  StartOptions,
  Host,
} from '../../runtime/environment';
import { checkSources, context, generateSources } from '../generation';
import type { CommandOptions } from '../config/options';
import { keepLogs, withLogs, type KeepSettings } from './logs';
import { planBunTests, planNodeTests } from './process-plan';
import { planVitest, runVitest, withCleanup } from './test-plan';

/** Releases the resources, after keeping their logs when asked to. */
function closeHost(
  host: Host,
  options: { readonly cwd: string; readonly logs?: KeepSettings },
  failed: boolean,
) {
  const { logs } = options;
  return withCleanup(
    async () => {
      if (logs) await keepLogs(host.outputs, logs);
    },
    () => host.close({ failed }),
  );
}

type ProcessRunner = 'node:test' | 'bun';

/** The command line, and how to name it in errors, that runs `files` with a runner that has its own process. */
function commandOf(runner: ProcessRunner, files: readonly string[], preload: string | undefined) {
  return runner === 'bun'
    ? (['bun', ['test', ...(preload ? ['--preload', preload] : []), ...files], 'bun test'] as const)
    : ([
        process.execPath,
        [...(preload ? ['--import', preload] : []), '--test', ...files],
        'node --test',
      ] as const);
}

/** Runs `files` with a runner that has its own process; each file reads the outputs from `TINFRA_OUTPUTS`. */
function runTestProcess(
  runner: ProcessRunner,
  cwd: string,
  files: readonly string[],
  options: {
    readonly outputs: unknown;
    readonly signal: AbortSignal;
    readonly outputRoot: string;
    readonly preload?: string;
    readonly onOutput?: CommandOptions['onOutput'];
  },
): Promise<void> {
  const { outputs, signal, preload, outputRoot, onOutput } = options;
  const [command, args, label] = commandOf(runner, files, preload);
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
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
          : fail(new Error(`${label} failed with exit code ${code}`)),
    );
  });
}

/** Runs `node --test` in `cwd`; each file reads the outputs of the resources from `TINFRA_OUTPUTS`. */
export function runNodeTest(
  cwd: string,
  files: readonly string[],
  options: Parameters<typeof runTestProcess>[3],
): Promise<void> {
  return runTestProcess('node:test', cwd, files, options);
}

/** Runs `bun test` in `cwd`; each file reads the outputs of the resources from `TINFRA_OUTPUTS`. */
export function runBunTest(
  cwd: string,
  files: readonly string[],
  options: Parameters<typeof runTestProcess>[3],
): Promise<void> {
  return runTestProcess('bun', cwd, files, options);
}

async function acquireHost(
  tinfra: Tinfra<Bindings>,
  names: readonly string[] | undefined,
  signal: AbortSignal,
  onProgress?: StartOptions['onProgress'],
) {
  signal.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  try {
    return await tinfra.host(names, {
      signal: controller.signal,
      ...(onProgress ? { onProgress } : {}),
    });
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function inferred(
  tinfra: Tinfra<Bindings>,
  options: Parameters<typeof runTinfra>[1],
): Promise<void> {
  const { cwd, files, only, runner, signal, outputRoot } = options;
  const plan =
    runner === 'node:test'
      ? await planNodeTests(cwd, files)
      : runner === 'bun'
        ? await planBunTests(cwd, files)
        : await planVitest(cwd, files);
  await withCleanup(
    async () => {
      options.onStart?.();
      const host = await acquireHost(tinfra, only ?? plan.needs, signal, options.onProgress);
      await withCleanup(
        async () => {
          options.onReady?.(host.outputs);
          if ('preload' in plan)
            await (runner === 'bun' ? runBunTest : runNodeTest)(cwd, plan.files, {
              outputs: host.outputs,
              signal,
              outputRoot,
              preload: plan.preload,
              ...(options.onOutput ? { onOutput: options.onOutput } : {}),
            });
          else await plan.run(host.outputs, outputRoot, signal, options.onOutput);
        },
        async (failed) => {
          await withCleanup(
            () => options.onWaitForKept?.(host, signal) ?? Promise.resolve(),
            () => closeHost(host, options, failed),
          );
        },
      );
    },
    async () => {
      if ('preload' in plan) await plan.close();
    },
  );
}

/**
 * Runs the tests of a `tinfra` project: acquires every resource once, in this process, and hands
 * their outputs to the test processes, which attach with `Tinfra.test`.
 */
export async function runTinfra(
  tinfra: Tinfra<Bindings>,
  options: {
    readonly cwd: string;
    readonly runner: string;
    readonly files: readonly string[];
    readonly only: readonly string[] | undefined;
    readonly signal: AbortSignal;
    readonly outputRoot: string;
    readonly onProgress?: StartOptions['onProgress'];
    readonly onStart?: () => void;
    readonly onReady?: (outputs: SessionOutputs) => void;
    readonly onWaitForKept?: (host: Pick<Host, 'kept'>, signal: AbortSignal) => Promise<void>;
    readonly onOutput?: CommandOptions['onOutput'];
    readonly logs?: KeepSettings;
  },
): Promise<void> {
  if (tinfra.testing().inferNeeds) return inferred(tinfra, options);
  options.onStart?.();
  const host = await acquireHost(tinfra, options.only, options.signal, options.onProgress);
  await withCleanup(
    async () => {
      options.onReady?.(host.outputs);
      if (options.runner === 'node:test' || options.runner === 'bun')
        return await runTestProcess(options.runner, options.cwd, options.files, {
          outputs: host.outputs,
          signal: options.signal,
          outputRoot: options.outputRoot,
          ...(options.onOutput ? { onOutput: options.onOutput } : {}),
        });
      await runVitest(options.cwd, options.files, {
        outputs: host.outputs,
        outputRoot: options.outputRoot,
        signal: options.signal,
        ...(options.onOutput ? { onOutput: options.onOutput } : {}),
      });
    },
    async (failed) => {
      await withCleanup(
        () => options.onWaitForKept?.(host, options.signal) ?? Promise.resolve(),
        () => closeHost(host, options, failed),
      );
    },
  );
}

/** Acquires the project's resources and runs its tests. */
export async function testProjects(options: CommandOptions = {}): Promise<void> {
  const project = await context(options);
  if (options.generate) {
    await generateSources(project, options);
  } else {
    const checked = await checkSources(project, options);
    const stale = checked.flatMap(({ stale: files }) => files);
    if (stale.length)
      throw new Error(
        `Generated files are missing or out of date: ${stale.join(', ')}. Run tinfra generate.`,
      );
    const unknown = checked.flatMap(({ unknown: files = [] }) => files);
    if (unknown.length)
      options.onWarning?.(
        `Using saved web evidence: ${unknown.join(', ')}. Live state and application/service changes were not verified.`,
      );
  }
  return runTinfra(project.tinfra, {
    ...withLogs(options, project.cwd),
    cwd: project.cwd,
    outputRoot: project.output ?? `${project.cwd}/.tinfra`,
    runner: options.runner ?? 'vitest',
    files: options.files ?? [],
    only: options.only,
    signal: project.signal,
  });
}
