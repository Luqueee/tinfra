import { execFile, spawn } from 'node:child_process';
import { freeLoopbackPort } from '../../core/port';

const ignore = () => {};

/** Quotes one argument for the POSIX shell that ssh runs on the host. */
export function quote(argument: string): string {
  return `'${argument.replaceAll("'", `'\\''`)}'`;
}

/**
 * Runs a command on the host and returns its trimmed stdout. A failure reports ssh's own message
 * and never the command, whose arguments may carry secrets.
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
        if (signal.aborted) return reject(error);
        reject(new Error(`ssh to "${host}" failed: ${stderr.trim() || error.message}`));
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
