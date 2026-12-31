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
import { withCleanup } from './cleanup';
import type { LaunchOptions } from './launchers/model';
import { launcherFor } from './launchers/registry';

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
    return await tinfra.runtime.host(names, {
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
  const plan = await launcherFor(runner).plan(cwd, files);
  const launch = (outputs: SessionOutputs): LaunchOptions => ({
    outputs,
    outputRoot,
    signal,
    ...(options.onOutput ? { onOutput: options.onOutput } : {}),
  });
  await withCleanup(
    async () => {
      options.onStart?.();
      const host = await acquireHost(tinfra, only ?? plan.needs, signal, options.onProgress);
      await withCleanup(
        async () => {
          options.onReady?.(host.outputs);
          await plan.run(launch(host.outputs));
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
      await plan.close();
    },
  );
}

/**
 * Runs the tests of a `tinfra` project: acquires selected resources in this process and hands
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
  const launcher = launcherFor(options.runner);
  launcher.require?.();
  if (tinfra.testing().inferNeeds) return inferred(tinfra, options);
  options.onStart?.();
  const host = await acquireHost(tinfra, options.only, options.signal, options.onProgress);
  await withCleanup(
    async () => {
      options.onReady?.(host.outputs);
      await launcher.run(options.cwd, options.files, {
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
