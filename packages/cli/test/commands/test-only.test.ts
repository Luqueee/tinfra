import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, delimiter, join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { testProjects } from 'tinfra';
import { main } from '../../src/commands/main';

let cwd = '';
const acquired = (name: string) => existsSync(join(cwd, `acquired-${name}`));
const run = (only: string[]) =>
  testProjects({ cwd, runner: 'node:test', files: ['noop.test.mjs'], only });

beforeAll(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'tinfra-test-only-'));
  const entry = JSON.stringify(resolve('packages/tinfra/src/index.ts'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'noop.test.mjs'), '');
  for (const name of ['a.test.ts', 'b.spec.ts']) await writeFile(join(cwd, name), '');
  // Each resource leaves a marker file when it is acquired; `api` depends on `db`.
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tinfra, ref } from ${entry};
const dir = ${JSON.stringify(cwd)};
const owned = (name, inputs = {}) => ({
  kind: 'probe', config: {}, inputs,
  provider: { kind: 'probe', ownership: 'owned', outputs: ['url'],
    acquire: async () => {
      writeFileSync(join(dir, 'acquired-' + name), '');
      return { outputs: { url: name }, ready: async () => {}, release: async () => {} };
    } },
});
export default tinfra
  .bind('db', owned('db'))
  .bind('cache', owned('cache'))
  .bind('api', ({ db }) => owned('api', { DB: ref(db, 'url') }));
`,
  );
});
const path = process.env['PATH'];
const directory = process.cwd();
const signal = new AbortController().signal;
afterEach(() => {
  process.env['PATH'] = path ?? '';
  process.chdir(directory);
});
afterAll(async () => {
  if (cwd) await rm(cwd, { recursive: true, force: true });
});

it('hosts only the selected bindings and their dependencies, and rejects unknown names', async () => {
  await expect(run(['missing'])).rejects.toThrow('missing');
  expect(['db', 'cache', 'api'].some(acquired)).toBe(false);
  await run(['api']);
  expect([acquired('db'), acquired('api'), acquired('cache')]).toEqual([true, true, false]);
});

// A `bun` that records how it was started and exits 3 when an argument contains "fail".
async function fakeBun() {
  const bin = join(cwd, 'bin');
  await mkdir(bin, { recursive: true });
  await writeFile(
    join(bin, 'bun'),
    `#!/bin/sh
{ printf '%s\\n' "$@"; echo "OUTPUTS=$TINFRA_OUTPUTS"; echo "CWD=$(pwd)"; } > "${cwd}/call"
case "$*" in *fail*) exit 3;; esac
`,
  );
  await chmod(join(bin, 'bun'), 0o755);
  process.env['PATH'] = [bin, path].join(delimiter);
}

it('runs bun test isolated over the files with the outputs, and succeeds on exit 0', async () => {
  await fakeBun();
  for (const name of ['db', 'cache', 'api'])
    await rm(join(cwd, `acquired-${name}`), { force: true });
  await testProjects({ cwd, runner: 'bun:test', files: ['a.test.ts', 'b.spec.ts'], signal });
  const call = (await readFile(join(cwd, 'call'), 'utf8')).split('\n');
  expect(call.slice(0, 4)).toEqual(['test', '--isolate', 'a.test.ts', 'b.spec.ts']);
  expect(
    call.some((line) => line.startsWith('OUTPUTS=') && line.includes('"db":{"url":"db"}')),
  ).toBe(true);
  expect(call.some((line) => line.startsWith('CWD=') && line.endsWith(basename(cwd)))).toBe(true);
  expect(acquired('db')).toBe(true);
});

it('passes the exit status of bun test on', async () => {
  await fakeBun();
  await expect(
    testProjects({ cwd, runner: 'bun:test', files: ['fail.test.ts'], signal }),
  ).rejects.toThrow('bun test failed with exit code 3');
});

it('fails before acquiring any resource when bun is not on the PATH', async () => {
  for (const name of ['db', 'cache', 'api'])
    await rm(join(cwd, `acquired-${name}`), { force: true });
  process.env['PATH'] = join(cwd, 'empty');
  await expect(
    testProjects({ cwd, runner: 'bun:test', files: ['a.test.ts'], signal }),
  ).rejects.toThrow('Bun is required');
  expect(['db', 'cache', 'api'].some(acquired)).toBe(false);
});

it('accepts --runner=bun:test and rejects other runners with usage listing all three', async () => {
  process.chdir(cwd);
  process.env['PATH'] = join(cwd, 'empty');
  await expect(main(['test', '--runner=bun:test'], signal)).rejects.toThrow('Bun is required');
  await expect(main(['test', '--runner=deno'], signal)).rejects.toThrow(
    '--runner=vitest|node:test|bun:test',
  );
});
