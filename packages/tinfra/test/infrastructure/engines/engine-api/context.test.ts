import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { contextFiles } from '../../../../src/infrastructure/engines/engine-api/context';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function context(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-context-'));
  directories.push(dir);
  for (const [name, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), content);
  }
  return dir;
}

describe('contextFiles', () => {
  it('sends everything when there is no .dockerignore', async () => {
    const dir = await context({ Dockerfile: '', 'src/a.ts': '', 'src/deep/b.ts': '' });
    expect(await contextFiles(dir)).toEqual(['Dockerfile', 'src/a.ts', 'src/deep/b.ts']);
  });

  it('drops ignored files at any depth and whole ignored directories', async () => {
    const dir = await context({
      '.dockerignore': 'node_modules\n**/*.log\nsub/ignored.txt\n',
      Dockerfile: '',
      'a.log': '',
      'node_modules/x/index.js': '',
      'sub/ignored.txt': '',
      'sub/keep.txt': '',
      'sub/deep/c.log': '',
    });
    expect(await contextFiles(dir)).toEqual(['.dockerignore', 'Dockerfile', 'sub/keep.txt']);
  });

  it('brings back what a negated pattern re-includes inside an ignored directory', async () => {
    const dir = await context({
      '.dockerignore': 'docs\n!docs/keep.md\n',
      Dockerfile: '',
      'docs/drop.md': '',
      'docs/keep.md': '',
    });
    expect(await contextFiles(dir)).toEqual(['.dockerignore', 'Dockerfile', 'docs/keep.md']);
  });
});
