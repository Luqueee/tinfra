import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { composeInfra, createDemo } from '../../../../src/project';

const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function parent(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-demo-'));
  roots.push(dir);
  return dir;
}

/** A fake package manager: the script runs in the demo directory with the install arguments. */
async function manager(script: string): Promise<[string, string]> {
  const file = join(await parent(), 'manager.cjs');
  await writeFile(file, script);
  return [process.execPath, file];
}

it('installs with the given command and hands its output to onOutput only', async () => {
  const stdout = vi.spyOn(process.stdout, 'write');
  const chunks: string[] = [];
  const cwd = await parent();
  const command = await manager(
    "process.stdout.write(process.argv.slice(2).join(' ')); process.stderr.write('warned');",
  );
  const result = await createDemo({
    cwd,
    command,
    onOutput: (stream, chunk) => chunks.push(`${stream}:${chunk}`),
  });
  expect(result).toEqual({ cwd: join(cwd, 'tinfra-demo'), manager: 'npm' });
  expect(chunks.toSorted()).toEqual([
    'stderr:warned',
    'stdout:install --ignore-scripts --no-audit --no-fund',
  ]);
  expect(stdout).not.toHaveBeenCalled();
  const manifest = await readFile(join(result.cwd, 'package.json'), 'utf8');
  expect(manifest).toMatch(/"tinfra": "\d+\.\d+\.\d+/);
});

it('never replaces an existing directory or dangling symlink', async () => {
  const cwd = await parent();
  const target = join(cwd, 'tinfra-demo');
  await mkdir(target);
  await writeFile(join(target, 'keep'), 'untouched');
  await expect(createDemo({ cwd })).rejects.toMatchObject({ code: 'demo_exists' });
  expect(await readFile(join(target, 'keep'), 'utf8')).toBe('untouched');
  await rm(target, { recursive: true });
  await symlink('missing', target);
  await expect(createDemo({ cwd })).rejects.toMatchObject({ code: 'demo_exists' });
});

it('fails with install-failed when the manager fails or cannot start', async () => {
  const command = await manager('process.exit(3);');
  await expect(createDemo({ cwd: await parent(), command })).rejects.toMatchObject({
    code: 'install_failed',
  });
  await expect(
    createDemo({ cwd: await parent(), command: ['tinfra-no-such-manager'] }),
  ).rejects.toMatchObject({ code: 'install_failed' });
});

it('ends the manager before rejecting with the reason of an abort', async () => {
  const controller = new AbortController();
  const reason = new Error('stop');
  let pid = 0;
  const command = await manager(
    'process.stdout.write(String(process.pid)); setInterval(() => {}, 1000);',
  );
  await expect(
    createDemo({
      cwd: await parent(),
      command,
      signal: controller.signal,
      onOutput: (_, chunk) => {
        pid = Number(chunk);
        controller.abort(reason);
      },
    }),
  ).rejects.toBe(reason);
  expect(pid).toBeGreaterThan(0);
  expect(() => process.kill(pid, 0)).toThrow();
});

it('composes nothing once aborted', async () => {
  const cwd = await parent();
  await writeFile(join(cwd, 'compose.yaml'), 'services:\n  cache:\n    image: redis:7\n');
  const reason = new Error('stop');
  await expect(
    composeInfra({
      cwd,
      name: 'demo',
      files: ['compose.yaml'],
      check: false,
      signal: AbortSignal.abort(reason),
    }),
  ).rejects.toBe(reason);
  await expect(readFile(join(cwd, '.tinfra/demo/infra.ts'))).rejects.toMatchObject({
    code: 'ENOENT',
  });
});
