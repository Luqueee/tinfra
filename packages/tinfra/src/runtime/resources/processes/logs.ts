import { appendFileSync, mkdirSync, rmSync } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** The session's own directory for service logs. */
export function logPath(session: string, id: string): string {
  const path = join(tmpdir(), `tinfra-${session}`, `${id.replaceAll(/[^\w.-]/g, '_')}.log`);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, '');
  return path;
}

/** Removes the log of a released resource and its directory when nothing else is left in it. */
export function removeLog(path: string): void {
  rmSync(path, { force: true });
  try {
    rmSync(dirname(path), { recursive: false });
  } catch {
    // Another resource of the session still has its log there.
  }
}

/** What a test can do with the output of a service or a job. */
export interface ServiceLogs {
  /** Everything printed so far, on standard output and error, one line per line. */
  text(): Promise<string>;
  /** Resolves with the first line that matches, new or already printed; rejects with the tail of the log on timeout. */
  waitFor(
    pattern: string | RegExp,
    options?: { readonly timeoutMs?: number; readonly signal?: AbortSignal },
  ): Promise<string>;
}

const pollMs = 25;

export function matches(pattern: string | RegExp, line: string): boolean {
  if (typeof pattern === 'string') return line.includes(pattern);
  pattern.lastIndex = 0;
  return pattern.test(line);
}

/** Reads the complete lines that were added to a file since the last call. */
function lineReader(path: string) {
  let offset = 0;
  let partial = '';
  return {
    async next(): Promise<string[]> {
      const handle = await open(path, 'r').catch(() => undefined);
      if (!handle) return [];
      try {
        const { size } = await handle.stat();
        if (size <= offset) return [];
        const chunk = Buffer.alloc(size - offset);
        await handle.read(chunk, 0, chunk.length, offset);
        offset = size;
        const lines = (partial + chunk.toString('utf8')).split('\n');
        partial = lines.pop() ?? '';
        return lines;
      } finally {
        await handle.close();
      }
    },
  };
}

/**
 * The log of a bound service or job, from its `log` output.
 *
 * @param outputs - What the binding gives the test; only `log` is read.
 * @returns Readers of that log; the log lives until the session releases the resource.
 * @example
 * ```ts
 * await logs(gateway).waitFor(/Module connected: greeter/);
 * ```
 */
export function logs(outputs: { readonly log: string }): ServiceLogs {
  const path = outputs.log;
  return {
    async text() {
      return readFile(path, 'utf8').catch(() => '');
    },
    async waitFor(pattern, { timeoutMs = 10_000, signal } = {}) {
      const deadline = Date.now() + timeoutMs;
      const reader = lineReader(path);
      for (;;) {
        signal?.throwIfAborted();
        const found = (await reader.next()).find((line) => matches(pattern, line));
        if (found !== undefined) return found;
        if (Date.now() >= deadline) {
          const tail = (await readFile(path, 'utf8').catch(() => '')).split('\n').slice(-20);
          throw new Error(
            `No line matching ${String(pattern)} within ${timeoutMs} ms. End of the log:\n${tail.join('\n')}`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }
    },
  };
}
