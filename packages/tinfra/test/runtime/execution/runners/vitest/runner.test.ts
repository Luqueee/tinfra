import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

it('stops a hung `afterAll` hook at the timeout it is given', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-vitest-hook-'));
  try {
    const entry = pathToFileURL(
      resolve('packages/tinfra/dist/runtime/execution/runners/vitest/index.js'),
    );
    await writeFile(
      join(root, 'hook.test.mjs'),
      `import { vitest } from '${entry.href}';
      vitest.test('passes', {}, () => {});
      vitest.afterAll(() => new Promise(() => {}), 100);`,
    );
    const runner = resolve('node_modules/vitest/vitest.mjs');
    const { status, stderr } = spawnSync('node', [runner, 'run', '--root', root], {
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(stderr).toContain('Hook timed out in 100ms');
    expect(status).toBe(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
