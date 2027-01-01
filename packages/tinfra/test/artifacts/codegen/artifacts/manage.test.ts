import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkArtifacts, planArtifacts, writeArtifacts } from '../../../../src/artifacts/artifacts';

const plan = {
  files: { 'client/user.ts': 'export const user = 1;\n' },
  generator: 'test-1',
  dependencies: {},
  sources: [],
};

it('checks drift without modifying files and preserves modified owned files', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'tinfra-artifacts-'));
  try {
    await writeArtifacts(plan, root);
    expect(await planArtifacts(plan, root)).toEqual(['client/user.ts', 'tinfra-manifest.json']);
    await writeFile(join(root, 'client/user.ts'), 'handwritten');
    const before = (await readdir(root, { recursive: true })).toSorted();
    expect(await checkArtifacts(plan, root)).toContain('client/user.ts');
    expect((await readdir(root, { recursive: true })).toSorted()).toEqual(before);
    expect(await planArtifacts(plan, root, { validateOwnership: false })).toEqual([
      'client/user.ts',
      'tinfra-manifest.json',
    ]);
    await expect(planArtifacts(plan, root)).rejects.toThrow('Refusing to overwrite');
    await expect(writeArtifacts(plan, root)).rejects.toThrow('Refusing to overwrite');
    expect(await readFile(join(root, 'client/user.ts'), 'utf8')).toBe('handwritten');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('plans destinations for a missing root without creating it', async () => {
  const parent = await mkdtemp(join(await realpath(tmpdir()), 'tinfra-artifacts-'));
  const root = join(parent, 'missing');
  try {
    expect(await planArtifacts(plan, root)).toEqual(['client/user.ts', 'tinfra-manifest.json']);
    await expect(readFile(root)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

it('rejects artifact paths escaping the output root', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'tinfra-artifacts-'));
  try {
    await expect(
      planArtifacts({ ...plan, files: { '../outside.ts': 'bad' } }, root),
    ).rejects.toThrow('Invalid generated path');
    await expect(
      writeArtifacts({ ...plan, files: { '../outside.ts': 'bad' } }, root),
    ).rejects.toThrow('Invalid generated path');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('does not take ownership of another generator manifest', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'tinfra-artifacts-'));
  try {
    await writeArtifacts(plan, root);
    await expect(writeArtifacts({ ...plan, generator: 'other-1' }, root)).rejects.toThrow(
      'delete that folder and generate again',
    );
    expect(await readFile(join(root, 'client/user.ts'), 'utf8')).toBe(plan.files['client/user.ts']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('preserves the original error from artifact preparation', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'tinfra-artifacts-'));
  const failure = new Error('preparation failed');
  const broken = {
    ...plan,
    get files(): typeof plan.files {
      throw failure;
    },
  };
  try {
    await expect(checkArtifacts(broken, root)).rejects.toBe(failure);
    await expect(writeArtifacts(broken, root)).rejects.toBe(failure);
    await expect(planArtifacts(broken, root)).rejects.toBe(failure);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('reports obsolete owned artifacts and removes them only when writing', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'tinfra-artifacts-'));
  try {
    await writeArtifacts(plan, root);
    const empty = { ...plan, files: {} };
    expect(await checkArtifacts(empty, root)).toEqual(['client/user.ts', 'tinfra-manifest.json']);
    expect(await readFile(join(root, 'client/user.ts'), 'utf8')).toBe(plan.files['client/user.ts']);
    expect(await planArtifacts(empty, root)).toEqual(['client/user.ts', 'tinfra-manifest.json']);
    await writeArtifacts(empty, root);
    await expect(readFile(join(root, 'client/user.ts'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await checkArtifacts(empty, root)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
