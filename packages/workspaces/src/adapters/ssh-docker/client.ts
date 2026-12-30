import { execFile, spawn } from 'node:child_process';
import { freeLoopbackPort } from '../../core/port';

const ignore = () => {};

/** Quotes one argument for the POSIX shell that ssh runs on the host. */
export function quote(argument: string): string {
  // `execFile` would throw with the whole command in its message.
  if (argument.includes('\0'))
    throw new Error('An argument for the SSH host cannot contain a null byte');
  return `'${argument.replaceAll("'", `'\\''`)}'`;
}

/**
 * Runs a command on the host and returns its trimmed stdout. A failure reports ssh's own message,
 * or its exit code or signal, and a cancellation rejects with the abort reason. Neither carries the
 * command, whose arguments may carry secrets.
 */
export function remote(
  ssh: string,
  host: string,
  command: readonly string[],
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      ssh,
      ['-o', 'BatchMode=yes', host, command.map(quote).join(' ')],
      { signal },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout.trim());
        // `error` holds the command in its message and properties, so none of it is passed on.
        if (signal.aborted) return reject(signal.reason);
        const reason =
          typeof error.code === 'number' ? `exit code ${error.code}` : (error.signal ?? error.code);
        reject(new Error(`ssh to "${host}" failed: ${stderr.trim() || reason}`));
      },
    );
  });
}

/** A local loopback port forwarded to a loopback port on the host. */
export interface Tunnel {
  readonly port: number;
  /** Rejects if the tunnel ends before {@link Tunnel.close}; it never resolves. */
  readonly failed: Promise<never>;
  close(): Promise<void>;
}

export async function openTunnel(ssh: string, host: string, remotePort: number): Promise<Tunnel> {
  const port = await freeLoopbackPort();
  const child = spawn(
    ssh,
    [
      '-N',
      '-o',
      'BatchMode=yes',
      '-o',
      'ExitOnForwardFailure=yes',
      '-L',
      `127.0.0.1:${port}:127.0.0.1:${remotePort}`,
      host,
    ],
    { stdio: 'ignore' },
  );
  let closing = false;
  const ended = new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
    child.once('error', () => resolve());
  });
  const failed = new Promise<never>((_resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (!closing) reject(new Error(`The SSH tunnel to "${host}" ended (${signal ?? code})`));
    });
  });
  // The consumer attaches its own handler; this one only keeps an early death from being unhandled.
  failed.catch(ignore);
  return {
    port,
    failed,
    async close() {
      closing = true;
      child.kill();
      await ended;
    },
  };
}
