import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { descriptorAdapter } from '../../../src/project/generation/adapters';
import { prepareBinding } from '../../../src/project/generation/prepare';

it('generates descriptor clients deterministically and protects owned files', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-client-'));
  try {
    const fixture = new URL(
      '../../sources/compiler/fixtures/descriptors/complete.pb',
      import.meta.url,
    );
    await mkdir(join(cwd, 'node_modules'));
    await symlink(join(process.cwd(), 'node_modules/@tinfra'), join(cwd, 'node_modules/@tinfra'));
    await symlink(
      join(process.cwd(), 'packages/tinfra/node_modules/@bufbuild'),
      join(cwd, 'node_modules/@bufbuild'),
    );
    await symlink(join(process.cwd(), 'node_modules/tinfra'), join(cwd, 'node_modules/tinfra'));
    await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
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
    expect(missing).toContain('.tinfra/api/client.ts');
    await prepareBinding({ ...options, write: true });
    const file = join(cwd, '.tinfra/api/client.ts');
    const before = await readFile(file, 'utf8');
    expect(before).toContain('transport.bind(');
    const usage = join(cwd, 'usage.ts');
    await writeFile(
      usage,
      `
import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';
import { createClient } from './.tinfra/api/client.js';
async function probe() {
  const generated = await createClient({ security: { kind: 'insecure' } })({ url: 'http://localhost:5000' });
  // @ts-expect-error generated input must reject numbers for uint64
  await generated['fixture.Tree'].get.call({ limit: 123 });
  await using lab = await tinfra.bind('api', external({ url: 'http://localhost:5000' }), {
    client: createClient({ security: { kind: 'insecure' } }),
  }).start({ needs: ['api'] });
  const result = await lab.values.api.client['fixture.Tree'].get.call({ value: 1n });
  const value: bigint = result.value;
  // @ts-expect-error uint64 input must not be a JavaScript number
  await lab.values.api.client['fixture.Tree'].get.call({ limit: 123 });
  return value;
}
void probe;
`,
    );
    const checked = spawnSync(
      join(process.cwd(), 'node_modules/.bin/tsc'),
      [
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'es2022',
        '--lib',
        'esnext,dom',
        '--module',
        'esnext',
        '--moduleResolution',
        'bundler',
        usage,
      ],
      { cwd, encoding: 'utf8' },
    );
    expect(checked.stdout).toBe('');
    expect(checked.stderr).toBe('');
    expect(checked.status).toBe(0);
    expect(await prepareBinding({ ...options, write: false })).toEqual([]);
    await writeFile(file, `${before}\n// edited\n`);
    expect(await prepareBinding({ ...options, write: false })).toContain('.tinfra/api/client.ts');
    await expect(prepareBinding({ ...options, write: true })).rejects.toThrow('modified file');
    expect(await readFile(file, 'utf8')).toBe(`${before}\n// edited\n`);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}, 30_000);

it('generates clients when the descriptor set lists an importing file before its dependency', async () => {
  const cwd = fileURLToPath(new URL('../fixtures/', import.meta.url));
  const plan = await descriptorAdapter.plan(
    { path: 'complete-reordered.pb', methods: ['fixture.Tree.Get'] },
    { cwd, signal: new AbortController().signal },
  );
  expect(plan.files['client.ts']).toContain('transport.bind(');
  expect(plan.files['service_pb.ts']).toContain('shared_pb');
});
