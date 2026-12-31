import { spawn, type ChildProcess } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { TinfraError } from '../errors';

/** Windows has no process groups: there the tree is ended with `taskkill`. */
const grouped = process.platform !== 'win32';
const interrupts = ['SIGINT', 'SIGTERM'] as const;

const failure = (message: string, cause?: Error) =>
  new TinfraError('migration_failed', message, cause && { cause });

/** Only the code of a Node error: the error itself quotes the arguments, which may hold secrets. */
function coded(error: unknown): Error & { readonly code: string } {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'unknown';
  return Object.assign(new Error(code), { code });
}

/** A command that could not even be spawned: Node's message would quote what it was given. */
export function unstartable(error: unknown): TinfraError {
  const cause = coded(error);
  return failure(`The migration command could not start (${cause.code})`, cause);
}

/** The `EPERM` in `error`; anything else is thrown on. */
function refusalOf(error: unknown) {
  const cause = coded(error);
  if (cause.code !== 'EPERM') throw error;
  return cause;
}

/** Signals the group of the command, and says whether anything was left in it. */
function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    if (coded(error).code === 'ESRCH') return false;
    throw error;
  }
}

/**
 * The command has its own group, so a cancel reaches what a wrapper such as `npm run` started. The
 * terminal no longer reaches it, so the interrupts of this process are passed on.
 */
function forwardInterrupts(pid: number): () => void {
  const detach = interrupts.map((name) => {
    const listener = () => {
      signalGroup(pid, name);
      // Nothing else listens: this listener replaced the default exit, so raise the signal again.
      if (process.listenerCount(name) === 0) process.kill(process.pid, name);
    };
    // First, so that the `once` listeners of others are still there to be counted.
    process.prependOnceListener(name, listener);
    return () => void process.off(name, listener);
  });
  return () => detach.forEach((off) => off());
}

/** A spawned command and how it ends: `undefined` when it exits 0. */
export function launch(
  command: readonly string[],
  env: Record<string, string>,
  cwd: string | undefined,
) {
  const [program = '', ...args] = command;
  const child: ChildProcess = spawn(program, args, {
    cwd,
    // No input: a command outside the terminal's group would hang on reading from it.
    stdio: ['ignore', 'inherit', 'inherit'],
    detached: grouped,
    env: { ...process.env, ...env },
  });
  const ended = new Promise<TinfraError | undefined>((resolve) => {
    child.on('error', (error) => resolve(unstartable(error)));
    child.once('exit', (code, signal) => {
      if (code === 0) return resolve(undefined);
      const how = code === null ? `was ended by ${signal}` : `exited with code ${code}`;
      resolve(failure(`Migration command ${how}`));
    });
  });
  const { pid } = child;
  const detach = grouped && pid !== undefined ? forwardInterrupts(pid) : () => {};
  return { child, ended, detach };
}

/**
 * Looks until `until` for the whole group to be gone: when the look that found it so came back, or
 * `undefined`. It looks at least once, and never again once it woke at or after `deadline`.
 */
async function gone(
  left: () => boolean,
  until: number,
  deadline: number,
): Promise<number | undefined> {
  while (left()) {
    const rest = until - performance.now();
    if (rest <= 0) return undefined;
    await sleep(Math.min(20, rest));
    if (performance.now() >= deadline) return undefined;
  }
  return performance.now();
}

/**
 * `SIGKILL`: when it found no group, or its refusal, which is thrown if `final` once the call came
 * back.
 */
function killGroup(pid: number, final: () => boolean): { goneAt?: number; denied?: Error } {
  try {
    return signalGroup(pid, 'SIGKILL') ? {} : { goneAt: performance.now() };
  } catch (error) {
    if (final()) throw error;
    return { denied: refusalOf(error) };
  }
}

/**
 * `SIGKILL` and the proof of it come out of the same budget, not out of one more wait. The budget is
 * [start, start + `budgetMs`): a group found gone later was not confirmed stopped within it.
 */
export async function stopGroup(pid: number, budgetMs: number): Promise<void> {
  const deadline = performance.now() + budgetMs;
  const inTime = () => performance.now() < deadline;
  let refused: Error | undefined;
  // A process group exiting on macOS can refuse both a probe and SIGKILL. Only its disappearance
  // confirms cleanup.
  const probe = () => {
    try {
      const left = signalGroup(pid, 0);
      // A group found gone says nothing against the refusal before it.
      if (left) refused = undefined;
      return left;
    } catch (error) {
      refused = refusalOf(error);
      return true;
    }
  };
  // A signal that finds no group leaves nothing to wait for, nor to kill.
  if (!signalGroup(pid, 'SIGTERM')) return;
  let goneAt = await gone(probe, deadline - Math.min(budgetMs / 2, 1000), deadline);
  let denied: Error | undefined;
  if (goneAt === undefined) {
    // With time left, a refusal that the probe did not share is a real one.
    ({ goneAt, denied } = killGroup(pid, () => !refused && inTime()));
    // With no time left there is no other look: it would not be part of the budget.
    if (goneAt === undefined && inTime()) goneAt = await gone(probe, deadline, deadline);
  }
  if (goneAt !== undefined && goneAt < deadline) return;
  // A later probe that was taken proves the group is there, not that the refused kill reached it.
  const cause = refused ?? denied;
  throw new TinfraError(
    'timeout',
    `The migration command was not confirmed stopped within ${budgetMs} ms`,
    cause && { cause },
  );
}

function stopTree(child: ChildProcess, pid: number, budgetMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const unstopped = (why: string) => {
      child.kill();
      reject(failure(`The migration command may still be running: taskkill ${why}`));
    };
    spawn('taskkill', ['/pid', String(pid), '/t', '/f'], {
      stdio: 'ignore',
      timeout: Math.max(budgetMs, 1),
    })
      .once('error', (error) => unstopped(`could not start (${coded(error).code})`))
      .once('exit', (code, signal) =>
        code === 0 ? resolve() : unstopped(`ended with ${signal ?? `code ${code}`}`),
      );
  });
}

/**
 * Ends the command and everything it started within `budgetMs`: asks first, then kills (on Windows
 * it kills at once), and waits for the end.
 *
 * @throws when the end is not confirmed.
 */
export async function stop(
  { child, ended }: ReturnType<typeof launch>,
  budgetMs: number,
): Promise<void> {
  const { pid } = child;
  if (pid !== undefined)
    await (grouped ? stopGroup(pid, budgetMs) : stopTree(child, pid, budgetMs));
  await ended;
}
