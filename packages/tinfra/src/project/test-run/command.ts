import { selectedResources, startedOutputs } from '../../runtime/environment';
import type { Bindings, Tinfra, StartOptions, Host } from '../../runtime/environment';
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
      if (logs) await keepLogs(startedOutputs(host), logs);
    },
    () => host.close({ failed }),
  );
}

/** The host of the run, which serves `only` and has started `preload`. */
async function acquireHost(
  tinfra: Tinfra<Bindings>,
  { only, signal, onProgress }: Parameters<typeof runTinfra>[1],
  preload: readonly string[] | undefined,
) {
  signal.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  try {
    return await tinfra.runtime.host(only, {
      signal: controller.signal,
      ...(preload ? { preload } : {}),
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
  const launch = (connection: string): LaunchOptions => ({
    connection,
    outputRoot,
    signal,
    ...(options.onOutput ? { onOutput: options.onOutput } : {}),
  });
  await withCleanup(
    async () => {
      options.onStart?.();
      const host = await acquireHost(tinfra, options, only ?? plan.needs);
      await withCleanup(
        async () => {
          options.onReady?.(startedOutputs(host));
          await plan.run(launch(host.connection));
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
 * Runs the tests of a `tinfra` project: this process is the host of the run, and the test processes
 * that `Tinfra.test` runs in ask it for the resources.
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
    readonly onReady?: CommandOptions['onReady'];
    readonly onWaitForKept?: (host: Pick<Host, 'kept'>, signal: AbortSignal) => Promise<void>;
    readonly onOutput?: CommandOptions['onOutput'];
    readonly logs?: KeepSettings;
  },
): Promise<void> {
  const launcher = launcherFor(options.runner);
  launcher.require?.();
  if (tinfra.testing().inferNeeds) return inferred(tinfra, options);
  options.onStart?.();
  // Without inference every resource the run may use is started first, as it is with it.
  const all = options.only ?? Object.keys(selectedResources(tinfra));
  const host = await acquireHost(tinfra, options, all);
  await withCleanup(
    async () => {
      options.onReady?.(startedOutputs(host));
      await launcher.run(options.cwd, options.files, {
        connection: host.connection,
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
