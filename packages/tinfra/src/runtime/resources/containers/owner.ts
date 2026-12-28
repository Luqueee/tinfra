import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';

/** The process that owns a session: enough to tell, later, whether it is still the same process. */
export interface Owner {
  readonly host: string;
  readonly pid: number;
  /** When the process started, as the operating system reports it; a reused pid has another. */
  readonly started: string;
}

/** The label that carries {@link formatOwner}. */
export const ownerLabel = 'tinfra.owner';

async function linuxStart(pid: number): Promise<string | undefined> {
  const stat = await readFile(`/proc/${pid}/stat`, 'utf8').catch(() => undefined);
  // Field 22 (clock ticks since boot); the command name before it may hold spaces and parentheses.
  return stat?.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
}

function psStart(pid: number): Promise<string | undefined> {
  // `lstart` is printed in the caller's language and time zone; the owner and whoever checks it
  // must read the same text, or a live process looks gone and its containers are removed.
  const env = { ...process.env, LC_ALL: 'C', TZ: 'UTC' };
  return new Promise((done) => {
    execFile('ps', ['-o', 'lstart=', '-p', String(pid)], { env }, (error, out) =>
      done(error ? undefined : out.trim() || undefined),
    );
  });
}

function processStart(pid: number): Promise<string | undefined> {
  return process.platform === 'linux' ? linuxStart(pid) : psStart(pid);
}

let current: Promise<Owner> | undefined;

/** The owner of this process; read once. */
export function currentOwner(): Promise<Owner> {
  current ??= processStart(process.pid).then((started) => ({
    host: hostname(),
    pid: process.pid,
    started: started ?? 'unknown',
  }));
  return current;
}

export function formatOwner(owner: Owner): string {
  return `${owner.host}:${owner.pid}:${owner.started}`;
}

/** Reads what {@link formatOwner} wrote; `undefined` for anything else. */
export function parseOwner(value: string): Owner | undefined {
  const match = /^([^:]+):(\d+):(.+)$/.exec(value);
  return match?.[1] && match[2] && match[3]
    ? { host: match[1], pid: Number(match[2]), started: match[3] }
    : undefined;
}

function exists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ESRCH');
  }
}

/**
 * Whether the owner is provably gone: on this host, and its pid no longer exists or belongs to a
 * process that started at another time. Anything that cannot be determined counts as alive.
 */
export async function isGone(owner: Owner): Promise<boolean> {
  if (owner.host !== hostname()) return false;
  if (!exists(owner.pid)) return true;
  const started = await processStart(owner.pid);
  return started !== undefined && owner.started !== 'unknown' && started !== owner.started;
}
