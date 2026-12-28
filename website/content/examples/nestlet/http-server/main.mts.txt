import { setTimeout as sleep } from 'node:timers/promises';
import { Machine, Network } from 'nestlet';

/** Polls until the server answers: a forwarded port is open before the service is ready. */
async function waitForHttp(url: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let cause: unknown;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return await response.text();
      cause = new Error(`HTTP ${response.status}`);
    } catch (error) {
      cause = error;
    }
    if (Date.now() > deadline) throw new Error(`no answer from ${url}`, { cause });
    await sleep(100);
  }
}

await using machine = await Machine.start(
  { image: 'python:3.12-alpine' },
  { network: Network.nat(), forward: 8000 },
);
await machine.files.write('/srv/index.html', new TextEncoder().encode('hello from the guest\n'));

// The server ends with this block, before the machine is destroyed.
await using server = await machine.spawn(['python', '-m', 'http.server', '8000', '--directory', '/srv']);

const { port } = machine.forward!;
process.stdout.write(await waitForHttp(`http://127.0.0.1:${port}/`, 30_000));
