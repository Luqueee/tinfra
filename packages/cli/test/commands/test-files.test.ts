import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, expect, it } from 'vitest';
import { testProjects } from 'tinfra';

let cwd = '';
afterAll(async () => {
  if (cwd) await rm(cwd, { recursive: true, force: true });
});

it('runs only the files given to `tinfra test`', async () => {
  cwd = await mkdtemp(join(tmpdir(), 'tinfra-test-files-'));
  const entry = resolve('packages/tinfra/src/index.ts');
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { tinfra } from ${JSON.stringify(entry)};\nexport default tinfra;\n`,
  );
  // Plain scripts: `node --test` runs them as test files, and they work under any runtime.
  for (const name of ['ok', 'bad']) {
    const marker = JSON.stringify(join(cwd, `ran-${name}`));
    await writeFile(
      join(cwd, `${name}.test.mjs`),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${marker}, '');\n`,
    );
  }
  await testProjects({ cwd, runner: 'node:test', files: ['ok.test.mjs'] });
  expect(existsSync(join(cwd, 'ran-ok'))).toBe(true);
  expect(existsSync(join(cwd, 'ran-bad'))).toBe(false);
});

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A project bound to `bun test`: one external `db`, and the test files given by name. */
async function project(files: Record<string, string>, inferNeeds = false) {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-bun-'));
  dirs.push(root);
  const src = resolve('packages/tinfra/src');
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  // `tinfra/bun` resolves to the built package, as it does for a user.
  await mkdir(join(root, 'node_modules'));
  await symlink(resolve('packages/tinfra'), join(root, 'node_modules/tinfra'), 'dir');
  await writeFile(
    join(root, 'tinfra.config.ts'),
    `import { external, tinfra } from ${JSON.stringify(`${src}/index.ts`)};
export default tinfra.bind('db', external({ url: 'postgres://db' })).testing({ inferNeeds: ${inferNeeds} });
`,
  );
  const header = `import { expect } from 'bun:test';
import { bunTest } from 'tinfra/bun';
import lq from './tinfra.config.ts';
const test = lq.test(bunTest);
`;
  for (const [name, body] of Object.entries(files))
    await writeFile(join(root, name), header + body);
  return root;
}

it('hands the outputs of tinfra test to the files, with explicit needs', async () => {
  const dir = await project({
    'db.test.ts': `test('sees the db', { needs: ['db'], timeout: 10_000 }, ({ db }) => {
  expect(db.url).toBe('postgres://db');
});
test('use acquires on demand', async ({ use }) => {
  expect((await use('db')).url).toBe('postgres://db');
});`,
  });
  await testProjects({ cwd: dir, runner: 'bun', files: [] });
});

it('infers the needs of a callback that destructures its bindings', async () => {
  const dir = await project(
    { 'db.test.ts': `test('sees the db', ({ db }) => { expect(db.url).toBe('postgres://db'); });` },
    true,
  );
  await testProjects({ cwd: dir, runner: 'bun', files: [] });
});

it('runs only the files given, and fails when a test fails', async () => {
  const dir = await project({
    'ok.test.ts': `test('ok', { needs: ['db'] }, () => {});`,
    'bad.test.ts': `test('bad', { needs: ['db'] }, () => { expect(1).toBe(2); });`,
  });
  await testProjects({ cwd: dir, runner: 'bun', files: ['ok.test.ts'] });
  await expect(testProjects({ cwd: dir, runner: 'bun', files: ['bad.test.ts'] })).rejects.toThrow(
    'bun test failed',
  );
});
