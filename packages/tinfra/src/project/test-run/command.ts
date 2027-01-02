import { cancelStarting, reportedBy, startedOutputs } from '../../runtime/environment';
import { classified } from './exit';
import type { ExitCode } from './exit';
import type { Launcher, LaunchOptions } from './launchers/model';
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
      if (!logs) return;
      await keepLogs(startedOutputs(host), logs).catch((error: unknown) => {
        throw classified(error, 3);
      });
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

/** Runs the runner, and fails unless every file that opened also said that it closed. */
async function runTests(
  launcher: Launcher,
  host: Host,
  { cwd, files }: { readonly cwd: string; readonly files: readonly string[] },
  options: Omit<LaunchOptions, 'connection'>,
) {
  let failure: { readonly error: unknown } | undefined;
  try {
    await launcher.run(cwd, files, { ...options, connection: host.connection });
  } catch (error) {
    failure = { error };
  }
  const { failures, unclosed } = reportedBy(host);
  if (unclosed && !options.signal?.aborted)
    throw classified(
      new Error('A test process ended before confirming its results and closure', {
        cause: failure?.error,
      }),
      3,
    );
  if (failure) throw classified(failure.error, 1, failures);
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
      await runTests(launcher, host, options, {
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
  // Until resources are asked for, what fails is the configuration; after that, the environment.
  let fallback: ExitCode = 2;
  const onStart = () => {
    fallback = 3;
    options.onStart?.();
  };
  try {
    await testProject({ ...options, onStart });
  } catch (error) {
    throw classified(error, error instanceof TypeError ? 3 : fallback);
  }
}

async function testProject(options: CommandOptions): Promise<void> {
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
