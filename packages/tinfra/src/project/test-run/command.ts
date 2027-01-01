import { cancelStarting, startedOutputs } from '../../runtime/environment';
import type { Bindings, Tinfra, StartOptions, Host } from '../../runtime/environment';
import { checkSources, context, generateSources } from '../generation';
import type { CommandOptions } from '../config/options';
import { checkAliases, type AliasCheck } from '../config';
import { keepLogs, withLogs, type KeepSettings } from './logs';
import { withCleanup } from './cleanup';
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

/** Aborting the run fails what is still starting; what is up stays until the runner has ended. */
function cancelOnAbort(host: Host, signal: AbortSignal): () => void {
  const cancel = () => cancelStarting(host, signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  return () => signal.removeEventListener('abort', cancel);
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
    readonly checkAliases?: AliasCheck | undefined;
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
  options.onStart?.();
  const { only, signal, onProgress } = options;
  signal.throwIfAborted();
  // Nothing starts here: each resource does when a test first asks for it.
  const host = await tinfra.runtime.host(only, onProgress ? { onProgress } : {});
  const detach = cancelOnAbort(host, signal);
  await withCleanup(
    async () => {
      options.onReady?.(startedOutputs(host));
      await launcher.run(options.cwd, options.files, {
        connection: host.connection,
        outputRoot: options.outputRoot,
        signal: options.signal,
        checkAliases: options.checkAliases,
        ...(options.onOutput ? { onOutput: options.onOutput } : {}),
      });
    },
    async (failed) => {
      detach();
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
  const outputRoot = project.output ?? `${project.cwd}/.tinfra`;
  const aliases = await checkAliases(project.cwd, project.configured, outputRoot);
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
    outputRoot,
    checkAliases: aliases,
    runner: options.runner ?? 'vitest',
    files: options.files ?? [],
    only: options.only,
    signal: project.signal,
  });
}
