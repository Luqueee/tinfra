import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { launch, supervise } from '../child';
import type { OwnedChild } from '../child';

const tailBytes = 64 * 1024;

/** A supervised process with a private channel: one line in on stdin, replies out on fd 3. */
export interface PrivateChild extends OwnedChild {
  /** What the process writes to fd 3. */
  readonly reply: Readable;
  /** The last 64 KiB it printed on standard output and error; never parsed. */
  output(): string;
}

/**
 * Starts a command whose only environment points at `home`, its working directory, and writes
 * `start` to its standard input. It is stopped with `stopService`, and killed with its group when
 * this process dies.
 */
export function spawnPrivate(options: {
  readonly command: readonly [string, ...string[]];
  readonly home: string;
  readonly start: string;
}): PrivateChild {
  const { home } = options;
  const [command, ...args] = options.command;
  const systemRoot = process.env['SystemRoot'];
  const env = {
    HOME: home,
    TMPDIR: home,
    TMP: home,
    TEMP: home,
    ...(systemRoot === undefined ? {} : { SystemRoot: systemRoot }),
  };
  const guard = launch(command, args, { cwd: home, env }, true);
  const supervised = supervise(guard);
  let tail = Buffer.alloc(0);
  const keep = (chunk: Buffer) => {
    tail = Buffer.concat([tail, chunk]).subarray(-tailBytes);
  };
  guard.stdout?.on('data', keep);
  guard.stderr?.on('data', keep);
  // A command that exits without reading fails the write; its exit is what gets reported.
  guard.stdin?.on('error', () => {});
  guard.stdin?.end(`${options.start}\n`);
  const reply = guard.stdio[4];
  if (!(reply instanceof Readable)) throw new Error('The private channel could not be opened');
  const pipes = [reply, guard.stderr].filter((pipe) => pipe !== null);
  return {
    ...supervised,
    marker: new Promise<string>(() => {}),
    pipes,
    reply,
    output: () => tail.toString(),
  };
}

/** Whether a command, this runtime by default, exits 0; blocks the event loop until it ends. */
export function succeedsSync(
  args: readonly string[],
  options: { readonly file?: string; readonly timeoutMs: number },
): boolean {
  const { file = process.execPath, timeoutMs } = options;
  return spawnSync(file, args, { stdio: 'ignore', timeout: timeoutMs }).status === 0;
}
