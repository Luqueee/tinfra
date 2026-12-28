import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach } from 'vitest';
import { declaration } from '../fixture';

const script = fileURLToPath(new URL('child.ts', import.meta.url));
const hooks = new URL('hooks.ts', import.meta.url).href;
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** Serves a project's files, counting requests; `gate` delays or withholds each answer. */
export async function server(
  cwd: string,
  gate: (response: ServerResponse) => Promise<boolean> = async () => true,
) {
  const requests: string[] = [];
  const http = createServer((request, response) => {
    const name = (request.url ?? '').slice(1);
    requests.push(name);
    void gate(response).then(async (serve) => {
      if (serve) response.end(await readFile(join(cwd, name)));
    });
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => {
    http.closeAllConnections();
    http.close();
  });
  const address = http.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  return { url: `http://127.0.0.1:${address.port}/`, requests };
}

export function child(action: string, cwd: string, url: string) {
  const input = JSON.stringify({ action, cwd, url, manifest: declaration });
  const node = process.versions['bun'] === undefined ? ['--import', hooks] : [];
  const running = spawn(process.execPath, [...node, script, input], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  cleanups.push(() => running.kill('SIGKILL'));
  const seen: string[] = [];
  const waiting: (() => void)[] = [];
  let errors = '';
  let done = false;
  const wake = () => {
    for (const resolve of waiting.splice(0)) resolve();
  };
  running.stderr.on('data', (chunk) => (errors += String(chunk)));
  createInterface({ input: running.stdout }).on('line', (line) => {
    seen.push(line);
    wake();
  });
  const exit = new Promise<NodeJS.Signals | number | null>((resolve) => {
    running.on('close', (status, signal) => {
      done = true;
      wake();
      resolve(signal ?? status);
    });
  });
  return {
    exit,
    seen,
    tell: (line = 'go') => running.stdin.write(`${line}\n`),
    kill: () => running.kill('SIGKILL'),
    /** The first line starting with `prefix`, past or future. */
    async line(prefix: string): Promise<string> {
      for (;;) {
        const found = seen.find((line) => line.startsWith(prefix));
        if (found !== undefined) return found;
        if (done) throw new Error(`child ended without "${prefix}": ${seen.join()}\n${errors}`);
        await new Promise<void>((resolve) => waiting.push(resolve));
      }
    },
  };
}
