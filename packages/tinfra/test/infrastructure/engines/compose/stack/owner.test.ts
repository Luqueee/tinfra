import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const docker = promisify(execFile);

/** Containers and networks of the Compose project, whatever tinfra labelled them. */
async function left(project: string): Promise<string[]> {
  const filter = ['-q', '--filter', `label=com.docker.compose.project=${project}`];
  const found = await Promise.all(
    [
      ['ps', '-a'],
      ['network', 'ls'],
    ].map((list) => docker('docker', [...list, ...filter])),
  );
  return found.flatMap(({ stdout }) => stdout.split('\n').filter(Boolean));
}

async function emptied(project: string, deadline: number): Promise<string[]> {
  const found = await left(project);
  if (found.length === 0 || Date.now() > deadline) return found;
  // Another process (the reaper) removes them: there is no event here, only the daemon to ask.
  await setTimeout(500);
  return emptied(project, deadline);
}

describe('a killed owner of a Compose stack', () => {
  it('leaves no container and no network', async () => {
    const session = `killed-${process.pid}-${Date.now()}`;
    const project = `tinfra-${session}`;
    // The killed process cannot remove its copy of the Compose files.
    const tmp = await mkdtemp(join(tmpdir(), 'compose-owner-'));
    const owner = spawn(
      process.execPath,
      [join(import.meta.dirname, 'owner.ts'), 'hold', session],
      {
        env: { ...process.env, TMPDIR: tmp },
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    );
    const exit = once(owner, 'exit');
    try {
      await Promise.race([
        once(owner.stdout, 'data'),
        exit.then(() => Promise.reject(new Error('The owner exited before its stack was up'))),
      ]);
      expect(await left(project)).toHaveLength(3);
      owner.kill('SIGKILL');
      await exit;
      expect(await emptied(project, Date.now() + 40_000)).toEqual([]);
    } finally {
      owner.kill('SIGKILL');
      await docker('docker', ['compose', '-p', project, 'down', '-v', '--remove-orphans']);
      await rm(tmp, { recursive: true, force: true });
    }
  }, 120_000);
});
