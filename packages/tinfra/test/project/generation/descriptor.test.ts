import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { descriptorAdapter } from '../../../src/project/generation/adapters';
import { prepareBinding } from '../../../src/project/generation/prepare';

const fixtures = new URL('../fixtures/', import.meta.url);

it('generates descriptor contracts deterministically and protects owned files', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-client-'));
  try {
    const fixture = new URL(
      '../../sources/compiler/fixtures/descriptors/complete.pb',
      import.meta.url,
    );
    await writeFile(join(cwd, 'service.pb'), await readFile(fixture));
    await expect(
      descriptorAdapter.plan(
        { path: 'service.pb', methods: ['fixture.Tree.Missing'] },
        { cwd, signal: new AbortController().signal },
      ),
    ).rejects.toThrow();
    const source = { kind: 'descriptor', path: 'service.pb', methods: ['fixture.Tree.Get'] };
    const options = {
      cwd,
      name: 'api',
      source,
      registry: new Map([['descriptor', descriptorAdapter]]),
      signal: new AbortController().signal,
    };
    const missing = await prepareBinding({ ...options, write: false });
    expect(missing).toContain('.tinfra/api/index.js');
    expect(missing).toContain('.tinfra/contracts/api.mjs');
    await prepareBinding({ ...options, write: true });
    const file = join(cwd, '.tinfra/api/index.js');
    const before = await readFile(file, 'utf8');
    expect(await prepareBinding({ ...options, write: false })).toEqual([]);
    await writeFile(file, `${before}\n// edited\n`);
    expect(await prepareBinding({ ...options, write: false })).toContain('.tinfra/api/index.js');
    await expect(prepareBinding({ ...options, write: true })).rejects.toThrow('modified file');
    expect(await readFile(file, 'utf8')).toBe(`${before}\n// edited\n`);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}, 30_000);

it('generates a contract when the descriptor set lists an importing file before its dependency', async () => {
  const plan = await descriptorAdapter.plan(
    { path: 'complete-reordered.pb', methods: ['fixture.Tree.Get'] },
    { cwd: fileURLToPath(fixtures), signal: new AbortController().signal },
  );
  expect(plan.files['index.js']).toContain('"fixture.Tree"');
  expect(plan.files['service_pb.js']).toContain('shared_pb');
});
