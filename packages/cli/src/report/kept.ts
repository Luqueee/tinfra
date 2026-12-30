import { createInterface } from 'node:readline/promises';
import type { Host } from 'tinfra/project';
import { log } from './log';

/**
 * Lists the databases that isolated bindings kept after failed tests and, in an interactive
 * terminal, waits for Enter, so the developer can connect before the session is released.
 */
export async function waitForKept(host: Pick<Host, 'kept'>, signal: AbortSignal): Promise<void> {
  const kept = await host.kept().catch(() => []);
  if (kept.length === 0) return;
  log.warn(`Kept after failed tests:\n${kept.map((url) => `  ${url}`).join('\n')}`);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return;
  const lines = createInterface({ input: process.stdin, output: process.stderr });
  await lines
    .question('Press Enter to remove them and finish... ', { signal })
    .catch(() => {})
    .finally(() => lines.close());
}
