import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { launcherScript } from '../../../src/infrastructure/service-resources/launcher';

let root = '';
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'tinfra-launcher-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

/** Runs an entry whose `start` is `body` and reads its output only after `wait` milliseconds. */
async function launch(runtime: string, body: string, wait: number) {
  const entry = join(root, 'entry.mjs');
  await writeFile(entry, `export const protocol = 1;\nexport async function start() {${body}}\n`);
  await writeFile(join(root, 'launcher.mjs'), launcherScript);
  const child = spawn(runtime, [join(root, 'launcher.mjs')], {
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
  });
  const closed = once(child, 'close');
  let output = '';
  let reply = '';
  child.stdio[3]?.on('data', (chunk) => (reply += String(chunk)));
  child.stdin.end(JSON.stringify({ version: 1, entry, directory: root, inputs: {} }));
  // A real wait: the pipe between two processes has to fill up, and nothing reports that it did.
  await delay(wait);
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => (output += String(chunk)));
  await closed;
  return { output, reply };
}

describe.each(['node', process.execPath])('a component that fails under %s', (runtime) => {
  it('delivers what it printed to a slow reader, also while it keeps printing', async () => {
    const body = `
      for (let line = 0; line < 4000; line++) process.stdout.write('noise ' + line + ' ' + 'n'.repeat(100) + '\\n');
      process.stderr.write('last words\\n');
      setInterval(() => process.stdout.write('still printing\\n'), 1);
      throw new Error('engine gave up');`;
    const { output, reply } = await launch(runtime, body, 500);
    expect(output).toContain('noise 3999 ');
    expect(output).toContain('last words');
    expect(reply).toContain('engine gave up');
  }, 30_000);

  it('still says why when it closed its own output', async () => {
    const body = `
      process.stdout.end();
      process.stderr.destroy();
      throw new Error('engine gave up');`;
    const { reply } = await launch(runtime, body, 0);
    expect(reply).toContain('engine gave up');
  }, 30_000);
});
