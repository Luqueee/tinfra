import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { Effect } from 'effect';
import { defaultStopTimeoutMs } from '..';
import type { ProcessConfig } from './model';

/** How the supervised command ended; `code` is `null` when a signal ended it or it never started. */
export interface ExitStatus {
  readonly code: number | null;
  readonly signal: string | null;
  /** Why the command could not start (`spawn ./migrate ENOENT`); it then has no exit of its own. */
  readonly startError?: string;
}

export interface OwnedChild {
  readonly process: ChildProcess;
  readonly marker: Promise<string>;
  readonly stopped: Promise<Error>;
  /** Resolves with the exit status of the command (not of its guard) when it ends. */
  readonly exit: Promise<ExitStatus>;
  readonly closed: Promise<void>;
  /** Streams of a private channel: read to their end after the group is stopped, then destroyed. */
  readonly pipes?: readonly Readable[];
}

const grouped = process.platform !== 'win32';

// Keep the app in the guard's process group. The IPC channel disappears even if the owner is killed.
const serviceGuard = `
const { spawn } = require('node:child_process');
let running = false;
let stopping = false;
process.once('disconnect', () => process.kill(-process.pid, 'SIGKILL'));
process.on('SIGTERM', () => {
  stopping = true;
  if (!running) process.exit(0);
});
process.once('message', ({ command, args, env, stdio }) => {
  running = true;
  const child = spawn(command, args, { env, stdio });
  const done = (message) => {
    running = false;
    if (stopping) process.exit(0);
    if (process.connected) process.send(message);
  };
  child.once('error', (error) => done({ message: error.message, code: error.code }));
  child.once('exit', (code, signal) =>
    done({ message: 'Service exited (code ' + code + ', signal ' + signal + ')', exit: { code, signal } }));
});
`;

// The guard owns a kill-on-close Windows Job so descendants cannot outlive it.
const windowsGuard = `
process.once('disconnect', () => process.exit(1));
process.once('message', async ({ command, args, env, stdio, jobModule, spawnModule }) => {
  try {
    const { WindowsJob, retainCurrentProcessJobUntilExit } = await import(jobModule);
    const { spawn } = require(require('node:url').fileURLToPath(spawnModule));
    retainCurrentProcessJobUntilExit(WindowsJob.create());
    const child = spawn(command, args, { env, stdio });
    const report = (message) => { if (process.connected) process.send(message); };
    child.once('error', (error) => report({ message: error.message, code: error.code }));
    child.once('exit', (code, signal) =>
      report({ message: 'Service exited (code ' + code + ', signal ' + signal + ')', exit: { code, signal } }));
  } catch (error) {
    if (process.connected) process.send({ message: error.message, code: error.code });
  }
});
`;

/**
 * Starts the guard that owns the command. With `channel`, the command gets exactly `service.env`,
 * reads the guard's standard input and writes its replies to file descriptor 3 (`stdio[4]` here).
 */
export function launch(
  command: string,
  args: readonly string[],
  service: Pick<ProcessConfig, 'cwd' | 'env'>,
  channel = false,
) {
  const env = channel ? service.env : { ...process.env, ...service.env };
  const stdio = channel ? ['inherit', 'inherit', 'inherit', 4] : ['ignore', 'inherit', 'inherit'];
  const modules = grouped
    ? {}
    : {
        jobModule: import.meta.resolve('@openclaw/proc-safe/windows-job'),
        spawnModule: import.meta.resolve('cross-spawn'),
      };
  const owner = spawn(process.execPath, ['-e', grouped ? serviceGuard : windowsGuard], {
    cwd: service.cwd,
    env: { ...process.env, NODE_OPTIONS: undefined },
    detached: grouped,
    stdio: channel ? ['pipe', 'pipe', 'pipe', 'ipc', 'pipe'] : ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  owner.send({ command, args, env, stdio, ...modules }, (error) => {
    if (error) owner.emit('error', error);
  });
  return owner;
}

function exitStatus(report: unknown): ExitStatus | undefined {
  if (typeof report !== 'object' || report === null || !('exit' in report)) return undefined;
  const { exit } = report;
  if (typeof exit !== 'object' || exit === null) return undefined;
  const code = 'code' in exit && typeof exit.code === 'number' ? exit.code : null;
  const signal = 'signal' in exit && typeof exit.signal === 'string' ? exit.signal : null;
  return { code, signal };
}

function serviceError(report: unknown): Error | undefined {
  if (typeof report !== 'object' || report === null || !('message' in report)) return undefined;
  if (typeof report.message !== 'string') return undefined;
  const error = new Error(report.message);
  return 'code' in report && typeof report.code === 'string'
    ? Object.assign(error, { code: report.code })
    : error;
}

/** How the command supervised by `guard` ends, also when either of them could not start. */
function commandExit(guard: ChildProcess): Promise<ExitStatus> {
  return new Promise((resolve) => {
    // The guard itself could not start (a `cwd` without permission): Node emits no 'exit' then.
    guard.on('error', (error) => resolve({ code: null, signal: null, startError: error.message }));
    guard.on('message', (message) => {
      const status = exitStatus(message);
      if (status) return resolve(status);
      // A start failure is reported without an exit, and the guard stays alive: without this the wait never ends.
      const error = serviceError(message);
      if (error) resolve({ code: null, signal: null, startError: error.message });
    });
    // The guard was killed first: there is no status of the command.
    guard.once('exit', () => resolve({ code: null, signal: 'guard' }));
  });
}

/** When the guard stops, and how the command and the guard's streams end. */
export function supervise(child: ChildProcess) {
  const stopped = new Promise<Error>((resolve) => {
    // `on`, not `once`: a failed start also fails the launch message (EPIPE), and a second
    // 'error' without a listener would crash the whole process.
    child.on('error', (error) => resolve(error));
    child.on('message', (message) => {
      const error = serviceError(message);
      if (error) resolve(error);
    });
    child.once('exit', (code, signal) =>
      resolve(new Error(`Service exited (code ${code}, signal ${signal})`)),
    );
  });
  const exit = commandExit(child);
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  return { process: child, stopped, exit, closed };
}

/** `heard` receives every line from the first one. */
export function spawnService(service: ProcessConfig, heard?: (line: string) => void): OwnedChild {
  const [command, ...args] = service.command;
  if (!command) throw new Error('Service command must contain an executable');
  // Node reports a missing cwd as `spawn <node> ENOENT`, which points at the wrong path.
  if (service.cwd !== undefined && !existsSync(service.cwd))
    throw new Error(`Service working directory does not exist: ${service.cwd}`);
  const child = launch(command, args, service);
  const supervised = supervise(child);
  // The lines go to the log file and to the observer; without an observer, error output reaches
  // this process's own, as it did when the child inherited it.
  const record = (line: string, stream: 'stdout' | 'stderr') => {
    if (service.log) appendFileSync(service.log, `${line}\n`);
    heard?.(line);
    if (service.observe?.output) service.observe.output(line);
    else if (stream === 'stderr') process.stderr.write(`${line}\n`);
  };
  const marker = new Promise<string>((resolve) => {
    const { stdout } = child;
    if (!stdout) return;
    createInterface({ input: stdout }).on('line', (line) => {
      record(line, 'stdout');
      if (line.startsWith('TINFRA_READY ')) resolve(line.slice('TINFRA_READY '.length));
    });
  });
  const { stderr } = child;
  if (stderr) createInterface({ input: stderr }).on('line', (line) => record(line, 'stderr'));
  return { ...supervised, marker };
}

function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ESRCH';
}

function sendSignal(child: OwnedChild, signal: 'SIGTERM' | 'SIGKILL'): void {
  const { pid } = child.process;
  try {
    if (grouped && pid !== undefined) process.kill(-pid, signal);
    else child.process.kill(signal);
  } catch (error) {
    if (!missing(error))
      throw new Error(`Failed to send ${signal} to service ${pid}`, { cause: error });
  }
}

function exited(child: OwnedChild): boolean {
  return child.process.exitCode !== null || child.process.signalCode !== null;
}

/** Whether the process, or anything left in its group, is still running. */
function running(child: OwnedChild): boolean {
  const { pid } = child.process;
  if (!exited(child) || !grouped || pid === undefined) return !exited(child);
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    if (missing(error)) return false;
    throw error;
  }
}

function gone(child: OwnedChild, waitMs: number, signal?: AbortSignal) {
  return Effect.promise(async () => {
    const until = performance.now() + waitMs;
    while (performance.now() < until) {
      if (!running(child)) return true;
      if (signal?.aborted) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return !running(child);
  });
}

/**
 * Stops the process and its group: `SIGTERM`, then `SIGKILL` for what is left after the grace, or
 * as soon as `signal` aborts. It also closes the output pipes, which a descendant that left the group
 * would keep open, and with them this process, or write to after its log is gone.
 */
export function stopService(child: OwnedChild, signal?: AbortSignal) {
  return Effect.gen(function* () {
    if (child.process.pid === undefined) {
      yield* Effect.promise(() => child.closed);
      return;
    }
    if (running(child)) {
      yield* Effect.try({ try: () => sendSignal(child, 'SIGTERM'), catch: (error) => error });
      if (!(yield* gone(child, defaultStopTimeoutMs, signal))) {
        yield* Effect.try({ try: () => sendSignal(child, 'SIGKILL'), catch: (error) => error });
        if (!(yield* gone(child, 1000)))
          yield* Effect.fail(new Error(`Service ${child.process.pid} did not exit after SIGKILL`));
      }
      if (!grouped) yield* Effect.promise(() => child.closed);
    }
    // What the command wrote last is still in the pipes; a descendant outside the group may keep them open.
    yield* Effect.promise(() => child.closed).pipe(Effect.timeoutOption(500));
    const { stdout, stderr } = child.process;
    for (const pipe of [...(child.pipes ?? []), stdout, stderr]) pipe?.destroy();
  });
}
