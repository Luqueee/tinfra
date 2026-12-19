import { $ } from 'bun';
import { join } from 'node:path';
import { expect, it } from 'bun:test';
import { buildState } from '../../src/build';
import { createTempDirectory } from '../../src/process';

const packages = ['left', 'right'].map((name) => ({
  name,
  path: name,
  dependencies: [],
  entries: [],
}));

async function workspace() {
  const root = await createTempDirectory('tinfra-build-');
  const write = (file: string, text = '') => Bun.write(join(root, file), text);
  for (const file of [
    'bun.lock',
    'patches/@grpc%2Fgrpc-js@1.14.3.patch',
    'package.json',
    'tsconfig.base.json',
    'tooling/policies/registry.json',
  ])
    await write(file);
  for (const { path } of packages) {
    for (const file of [
      'package.json',
      'tsconfig.json',
      'src/index.ts',
      'dist/index.js',
      'dist/index.d.ts',
    ])
      await write(`${path}/${file}`);
  }
  await (await buildState(root, packages, true)).finish();
  return { root, write };
}

it('reuses unchanged packages but re-bundles a changed source even if its length is unchanged', async () => {
  const { root, write } = await workspace();
  try {
    await write('left/src/index.ts', 'export const value = 1;');
    await (await buildState(root, packages, false)).finish();
    await write('left/src/index.ts', 'export const value = 2;');
    const changed = await buildState(root, packages, false);
    expect(changed.rebuild).toBe(false);
    expect(packages.map((_, index) => changed.bundle(index))).toEqual([true, false]);
    await changed.finish();
    const warm = await buildState(root, packages, false);
    expect(packages.map((_, index) => warm.bundle(index))).toEqual([false, false]);
  } finally {
    await $`rm -rf ${root}`.quiet();
  }
});

it.each([
  'source removal',
  'missing declaration',
  'changed lockfile',
  'changed patch',
  'interrupted build',
])('discards incremental state on %s', async (event) => {
  const { root, write } = await workspace();
  try {
    if (event === 'source removal') await $`rm ${join(root, 'left/src/index.ts')}`.quiet();
    if (event === 'missing declaration') await $`rm ${join(root, 'right/dist/index.d.ts')}`.quiet();
    if (event === 'changed lockfile') await write('bun.lock', 'new lock');
    if (event === 'changed patch') await write('patches/@grpc%2Fgrpc-js@1.14.3.patch', 'new patch');
    if (event === 'interrupted build') await buildState(root, packages, false);
    expect((await buildState(root, packages, false)).rebuild).toBe(true);
  } finally {
    await $`rm -rf ${root}`.quiet();
  }
});
