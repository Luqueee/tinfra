/**
 * What the component process runs: it reads the start message from standard input, loads the entry
 * and answers once on file descriptor 3. `SIGTERM` aborts the entry's `signal`, awaits `stop` and
 * exits.
 */
export const launcherScript = `
import { mkdirSync, readFileSync, writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function send(message) {
  const data = Buffer.from(JSON.stringify(message) + '\\n');
  for (let at = 0; at < data.length; ) at += writeSync(3, data, at);
}
function fail(error) {
  send({ type: 'failed', message: String(error?.message ?? error).slice(0, 8000) });
  process.exit(1);
}
const controller = new AbortController();
let running;
process.once('SIGTERM', async () => {
  controller.abort();
  try {
    await (await running)?.stop?.();
  } finally {
    process.exit(0);
  }
});
try {
  const start = JSON.parse(readFileSync(0, 'utf8'));
  const entry = await import(pathToFileURL(start.entry).href);
  if (entry.protocol !== start.version) {
    send({ type: 'failed', protocol: entry.protocol ?? null, message: 'unsupported protocol' });
    process.exit(1);
  }
  const { directory, inputs } = start;
  mkdirSync(directory, { recursive: true });
  running = entry.start({ directory, inputs, signal: controller.signal });
  const result = await running;
  send({ type: 'ready', protocol: entry.protocol, outputs: result?.outputs ?? {} });
} catch (error) {
  fail(error);
}
`;
