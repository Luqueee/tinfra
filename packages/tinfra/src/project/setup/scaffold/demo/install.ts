import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { Effect } from 'effect';
import { ProjectError } from '../../errors';
import type { DemoOptions } from './types';

/** cross-spawn ships no types; it has the signature of `spawn`. */
function isSpawn(value: unknown): value is typeof spawn {
  return typeof value === 'function';
}

function kill(child: ChildProcess, signal: 'SIGTERM' | 'SIGKILL'): void {
  if (process.platform !== 'win32' || child.pid === undefined) {
    child.kill(signal);
    return;
  }
  // A shim runs under cmd.exe: only the whole tree takes the manager down with it.
  spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' }).on('error', () =>
    child.kill(),
  );
}

/** Ends the manager and resolves once it is gone, forcing it when it ignores the request. */
async function stop(child: ChildProcess, closed: Promise<void>): Promise<void> {
  kill(child, 'SIGTERM');
  const force = setTimeout(() => {
    kill(child, 'SIGKILL');
    // A descendant that outlives the manager keeps the pipes, and 'close', open.
    child.stdout?.destroy();
    child.stderr?.destroy();
  }, 5000);
  await closed;
  clearTimeout(force);
}

function run(
  [command, ...args]: readonly [string, ...string[]],
  cwd: string,
  onOutput: DemoOptions['onOutput'],
) {
  return Effect.callback<number | null, unknown>((resume) => {
    // Unlike `spawn`, it also runs `.cmd` shims such as `npm` on Windows.
    const crossSpawn: unknown = createRequire(import.meta.url)('cross-spawn');
    if (!isSpawn(crossSpawn)) throw new Error('cross-spawn did not load');
    const child = crossSpawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
    for (const stream of ['stdout', 'stderr'] as const)
      child[stream]?.setEncoding('utf8').on('data', (chunk: string) => onOutput?.(stream, chunk));
    child.once('error', (error) => resume(Effect.fail(error)));
    child.once('close', (code) => resume(Effect.succeed(code)));
    return Effect.promise(() => stop(child, closed));
  });
}

function failed(message: string, cause?: unknown): ProjectError {
  const hint = 'Read the output of the package manager, then remove tinfra-demo and try again';
  return new ProjectError('install_failed', message, hint, { cause });
}

export async function install(
  options: Required<Pick<DemoOptions, 'cwd' | 'manager' | 'command'>> &
    Pick<DemoOptions, 'signal' | 'onOutput'>,
): Promise<void> {
  const { cwd, manager, command, signal } = options;
  const argv: [string, ...string[]] = [
    ...command,
    'install',
    '--ignore-scripts',
    ...(manager === 'npm' ? ['--no-audit', '--no-fund'] : []),
    ...(manager === 'pnpm' ? ['--ignore-workspace'] : []),
  ];
  const code = await Effect.runPromise(
    run(argv, cwd, options.onOutput),
    signal ? { signal } : undefined,
  ).catch((error: unknown) => {
    signal?.throwIfAborted();
    throw failed(`${manager} install could not run`, error);
  });
  signal?.throwIfAborted();
  if (code !== 0) throw failed(`${manager} install failed with exit code ${code}`);
}
