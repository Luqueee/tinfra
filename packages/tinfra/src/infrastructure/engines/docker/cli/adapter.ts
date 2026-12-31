import { spawn } from 'node:child_process';

export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Calls `onLine` with each complete non-empty line of what is pushed; `flush` emits the rest. */
function lineSink(onLine: ((line: string) => void) | undefined) {
  let pending = '';
  const emit = (line: string) => {
    if (line.trim() !== '') onLine?.(line);
  };
  return {
    push(data: string) {
      if (!onLine) return;
      const lines = (pending + data).split(/\r?\n/);
      pending = lines.pop() ?? '';
      lines.forEach(emit);
    },
    flush() {
      emit(pending);
      pending = '';
    },
  };
}

/** Rejections of commands whose process never existed. */
const unlaunched = new WeakSet<Error>();

export function neverLaunched(error: unknown): boolean {
  return error instanceof Error && unlaunched.has(error);
}

/** Runs a command; `onLine` receives its output (standard output and error) line by line as it runs. */
export function command(
  binary: string,
  args: readonly string[],
  signal?: AbortSignal,
  onLine?: (line: string) => void,
): Promise<CommandResult> {
  signal?.throwIfAborted();
  return new Promise<CommandResult>((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const out = lineSink(onLine);
    const err = lineSink(onLine);
    child.stdout.setEncoding('utf8').on('data', (data: string) => {
      stdout += data;
      out.push(data);
    });
    child.stderr.setEncoding('utf8').on('data', (data: string) => {
      stderr += data;
      err.push(data);
    });
    const abort = () => {
      child.kill();
    };
    signal?.addEventListener('abort', abort, { once: true });
    child.once('error', (error) => {
      if (child.pid === undefined) unlaunched.add(error);
      reject(error);
    });
    child.once('close', (code) => {
      out.flush();
      err.flush();
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(signal.reason);
      else resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

export async function checked(
  binary: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<string> {
  const result = await command(binary, args, signal);
  if (result.code !== 0) throw new Error(result.stderr || `Docker exited with code ${result.code}`);
  return result.stdout;
}
