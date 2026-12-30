import assert from 'node:assert/strict';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { artifacts } from '../../../../dist/artifacts/codegen/index.js';

if (process.platform !== 'win32') throw new Error('This smoke test requires Windows');
const root = await mkdtemp(join(await realpath(tmpdir()), 'tinfra-publication-'));
const plan = {
  files: { 'nested/file.ts': 'content\n' },
  generator: 'test-1',
  dependencies: {},
  sources: [],
};
try {
  const info = await lstat(root, { bigint: true });
  const output = join(root.toUpperCase(), 'output');
  if (info.dev === 0n || info.ino === 0n) {
    await assert.rejects(artifacts.writeNew(plan, output), /nonzero device and inode identities/);
    assert.deepEqual(await readdir(root), []);
    console.log('PASS unavailable identity: diagnostic and no staging');
  } else {
    await artifacts.writeNew(plan, output);
    assert.deepEqual(await artifacts.check(plan, output), []);
    assert.equal(await readFile(join(output, 'nested/file.ts'), 'utf8'), 'content\n');
    await assert.rejects(artifacts.writeNew(plan, output), /already exists/);
    assert.equal(await readFile(join(output, 'nested/file.ts'), 'utf8'), 'content\n');
    const retry = join(root.toUpperCase(), 'retry');
    await assert.rejects(
      artifacts.writeNew({ ...plan, files: { file: 'one', 'file/nested': 'two' } }, retry),
    );
    await assert.rejects(lstat(retry), { code: 'ENOENT' });
    await artifacts.writeNew(plan, retry);
    assert.deepEqual(await artifacts.check(plan, retry), []);
    const target = join(root, 'target');
    const link = join(root, 'link');
    await mkdir(target);
    await writeFile(join(target, 'marker'), 'untouched');
    await symlink(target, link, 'junction');
    await assert.rejects(artifacts.writeNew(plan, join(root.toUpperCase(), 'link', 'output')));
    assert.equal((await lstat(link)).isSymbolicLink(), true);
    assert.deepEqual(await readdir(target), ['marker']);
    assert.equal(await readFile(join(target, 'marker'), 'utf8'), 'untouched');
    console.log('PASS case-varied publish, check, collision, retry and junction preservation');
  }
  console.log(`Node ${process.version}; device ${info.dev}; inode ${info.ino}`);
} finally {
  await rm(root, { recursive: true, force: true });
}
