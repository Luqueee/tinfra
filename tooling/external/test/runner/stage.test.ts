import { $ } from 'bun';
import { join } from 'node:path';
import { expect, it } from 'bun:test';
import { copyCaseFiles, createTempDirectory } from '../../src/runner';

it('materializes regular .ts.txt templates and rejects ambiguous destinations', async () => {
  const root = await createTempDirectory('tinfra-case-test-');
  try {
    const source = join(root, 'source');
    const target = join(root, 'target');
    await $`mkdir ${source} ${target}`.quiet();
    await Bun.write(join(source, 'external.test.ts.txt'), 'test content');
    await $`ln -s /nonexistent ${join(source, 'ignored.test.ts.txt')}`.quiet();
    await copyCaseFiles(source, target);
    expect(await Bun.file(join(target, 'external.test.ts')).text()).toBe('test content');
    await Bun.write(join(source, 'external.test.ts'), 'ambiguous');
    await expect(copyCaseFiles(source, target)).rejects.toThrow('Duplicate staged case file');
  } finally {
    await $`rm -rf ${root}`.quiet();
  }
});
