import { $ } from 'bun';
import { join } from 'node:path';
import { expect, it } from 'bun:test';
import { createTempDirectory, stageGoProxy } from '../../src/runner';

it('stages only checksum-locked module versions with Go path escaping', async () => {
  const root = await createTempDirectory('tinfra-go-test-');
  try {
    const cache = join(root, 'cache');
    const entries = join(cache, 'cache/download/example.com/!module/@v');
    for (const file of ['v1.0.0.mod', 'v1.0.0.zip', 'v1.0.0.info', 'v2.0.0.zip'])
      await Bun.write(join(entries, file), file);
    const sum = join(root, 'go.sum');
    await Bun.write(
      sum,
      'example.com/Module v1.0.0 h1:YWJjZA==\nexample.com/Module v1.0.0/go.mod h1:YWJjZA==\n',
    );
    await stageGoProxy(cache, root, [sum]);
    const staged = join(root, 'go-proxy/example.com/!module/@v');
    expect(await Bun.file(join(staged, 'v1.0.0.zip')).text()).toBe('v1.0.0.zip');
    expect(await Bun.file(join(staged, 'v1.0.0.mod')).text()).toBe('v1.0.0.mod');
    expect(await Bun.file(join(staged, 'v2.0.0.zip')).exists()).toBe(false);
    await Bun.write(sum, '../outside v1.0.0 h1:YWJjZA==\n');
    await expect(stageGoProxy(cache, root, [sum])).rejects.toThrow('Invalid Go module');
  } finally {
    await $`rm -rf ${root}`.quiet();
  }
});
