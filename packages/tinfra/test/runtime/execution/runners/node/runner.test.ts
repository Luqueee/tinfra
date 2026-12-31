import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { nodeTest } from '../../../../../src/runtime/execution/runners/node';

afterEach(() => {
  delete process.env['TINFRA_OUTPUTS'];
});

it('has no outputs outside tinfra test', () => {
  expect(nodeTest.outputs()).toBeUndefined();
});

it('reads the outputs tinfra test hands over', () => {
  process.env['TINFRA_OUTPUTS'] = JSON.stringify({ db: { url: 'postgres://db' } });
  expect(nodeTest.outputs()).toEqual({ db: { url: 'postgres://db' } });
});

it('rejects outputs that are not those of a project', () => {
  process.env['TINFRA_OUTPUTS'] = JSON.stringify({ db: { port: 5432 } });
  expect(() => nodeTest.outputs()).toThrow('TINFRA_OUTPUTS');
});

it('aborts the signal of a test that times out', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-node-signal-'));
  try {
    const entry = pathToFileURL(
      resolve('packages/tinfra/dist/runtime/execution/runners/node/index.js'),
    );
    await writeFile(
      join(root, 'slow.test.mjs'),
      `import { nodeTest } from '${entry.href}';
      nodeTest.test('slow', { timeout: 200 }, async ({ signal }) => {
        signal.addEventListener('abort', () => console.log('stopped'));
        await new Promise((done) => setTimeout(done, 2_000));
      });`,
    );
    const { status, stdout } = spawnSync('node', ['--test', 'slow.test.mjs'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(status).toBe(1);
    expect(stdout).toContain('stopped');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('stops a hung `afterAll` hook at the timeout it is given', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-node-hook-'));
  try {
    const entry = pathToFileURL(
      resolve('packages/tinfra/dist/runtime/execution/runners/node/index.js'),
    );
    await writeFile(
      join(root, 'hook.test.mjs'),
      `import { nodeTest } from '${entry.href}';
      nodeTest.test('passes', {}, () => {});
      nodeTest.afterAll(() => new Promise((done) => setTimeout(done, 1_000)), 100);`,
    );
    const { status, stdout } = spawnSync('node', ['--test', 'hook.test.mjs'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(status).toBe(1);
    expect(stdout).toContain('timed out after 100ms');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
