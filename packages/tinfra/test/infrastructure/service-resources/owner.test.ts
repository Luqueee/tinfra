import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reapStateDirectories } from '../../../src/runtime/resources/containers';
import { cwd, prepare, root, stateDirectories, useCache } from './fixture';

useCache();

async function refusesEventually(url: string) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const open = await fetch(url, { signal: AbortSignal.timeout(20) }).then(
      () => true,
      (error: unknown) => error instanceof Error && error.name === 'TimeoutError',
    );
    if (!open) return true;
  }
  return false;
}

describe('a killed owner', () => {
  it('frees the port of a busy component and leaves a directory the next run removes', async () => {
    await prepare();
    const owner = spawn(process.execPath, [join(import.meta.dirname, 'owner.ts'), cwd], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const line: unknown[] = await once(owner.stdout, 'data');
    const url = String(line[0]).trim();
    owner.kill('SIGKILL');
    await once(owner, 'exit');
    expect(await refusesEventually(url)).toBe(true);
    expect(await stateDirectories()).toHaveLength(1);
    await reapStateDirectories();
    expect(await stateDirectories()).toEqual([]);
  }, 30_000);

  it('keeps directories whose owner is alive or cannot be read', async () => {
    const tmp = join(root, 'tmp');
    const kept = ['tinfra-state-unowned', 'tinfra-state-unreadable'];
    for (const name of kept) await mkdir(join(tmp, name));
    await writeFile(join(tmp, 'tinfra-state-unreadable', 'owner'), 'nonsense');
    await reapStateDirectories();
    expect(await stateDirectories()).toEqual(expect.arrayContaining(kept));
  });
});
