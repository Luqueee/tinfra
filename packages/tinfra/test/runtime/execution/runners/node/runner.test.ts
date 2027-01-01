import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

it('takes the connection out of the environment while it loads, and keeps it', () => {
  const entry = pathToFileURL(
    resolve('packages/tinfra/dist/runtime/execution/runners/node/index.js'),
  );
  // What the test process sees: the adapter answers, and a process it starts inherits nothing.
  const script = `
    import { spawnSync } from 'node:child_process';
    const { nodeTest } = await import('${entry.href}');
    const child = spawnSync(process.execPath, ['-p', 'process.env.TINFRA_CONNECTION ?? "none"']);
    console.log(nodeTest.connection(), String(child.stdout).trim());`;
  const { stdout } = spawnSync('node', ['--input-type=module', '-e', script], {
    encoding: 'utf8',
    env: { ...process.env, TINFRA_CONNECTION: 'secret' },
  });
  expect(stdout.trim()).toBe('secret none');
});

it('fails the run when a release fails in a process that something keeps alive', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-node-release-'));
  try {
    const entry = pathToFileURL(
      resolve('packages/tinfra/dist/runtime/execution/runners/node/index.js'),
    );
    await writeFile(
      join(root, 'release.test.mjs'),
      `import { nodeTest } from '${entry.href}';
      setInterval(() => {}, 1_000);
      nodeTest.test('passes', {}, () => {});
      nodeTest.afterAll(() => Promise.reject(new Error('release hung')), 5_000);`,
    );
    const { status, stdout } = spawnSync('node', ['--test', 'release.test.mjs'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(status).toBe(1);
    expect(stdout).toContain('release hung');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('lets the other releases finish before it ends a process whose release failed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-node-releases-'));
  try {
    const entry = pathToFileURL(
      resolve('packages/tinfra/dist/runtime/execution/runners/node/index.js'),
    );
    await writeFile(
      join(root, 'releases.test.mjs'),
      `import { describe } from 'node:test';
      import { nodeTest } from '${entry.href}';
      setInterval(() => {}, 1_000);
      describe('first', () => {
        nodeTest.test('passes', {}, () => {});
        nodeTest.afterAll(() => Promise.reject(new Error('release failed')), 5_000);
      });
      describe('second', () => {
        nodeTest.test('is slow', {}, () => new Promise((done) => setTimeout(done, 1_500)));
        nodeTest.afterAll(() => console.log('second released'), 5_000);
      });`,
    );
    const { status, stdout } = spawnSync('node', ['--test', 'releases.test.mjs'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(status).toBe(1);
    expect(stdout).toContain('second released');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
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
