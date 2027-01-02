import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const bin = resolve(import.meta.dirname, '../../dist/commands/bin.js');
let cwd = '';
const marker = () => join(cwd, 'started');
const run = (...args: string[]) =>
  spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });

beforeAll(async () => {
  // Inside the repository, so that the test file resolves `tinfra` as an installed project does.
  cwd = await mkdtemp(resolve('packages/cli/.tinfra-doctor-'));
  const entry = JSON.stringify(resolve('packages/tinfra/src/index.ts'));
  const resources = JSON.stringify(resolve('packages/tinfra/src/infrastructure/index.ts'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(
    join(cwd, 'bad.test.mjs'),
    `import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';
import { nodeTest } from 'tinfra/node-test';
const test = tinfra.bind('bad', external({ url: 'unused' })).test(nodeTest);
test('uses bad', { needs: ['bad'] }, () => {});
`,
  );
  // Both services would leave a marker file if they were started.
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { tinfra } from ${entry}; import { service } from ${resources};
const touch = [process.execPath, '-e', "require('fs').writeFileSync(" + ${JSON.stringify(JSON.stringify(marker()))} + ", '')"];
const ready = { type: 'started' };
export default tinfra
  .bind('good', service({ command: touch, ready, requires: [{ bin: 'node' }] }))
  .bind('bad', service({ command: touch, ready, requires: [
    { bin: 'node' }, { bin: 'no-such-binary-xyz', hint: 'install it' }, { bin: './no/such/path' },
  ] }));
`,
  );
});
afterAll(() => rm(cwd, { recursive: true, force: true }));

it('doctor lists every missing executable with its hint and exits 1', () => {
  const result = run('doctor');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('✗ bad needs `no-such-binary-xyz` in PATH → install it\n');
  expect(result.stderr).toContain('✗ bad needs `./no/such/path` in PATH\n');
  expect(result.stderr).not.toContain('needs `node`');
  expect(existsSync(marker())).toBe(false);
});

it('doctor --only checks just those bindings and exits 0 when nothing is missing', () => {
  const result = run('doctor', '--only=good');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('All required executables were found');
  expect(existsSync(marker())).toBe(false);
});

it('doctor takes no names and no test options', () => {
  for (const args of [
    ['doctor', 'extra'],
    ['doctor', '--runner=vitest'],
    ['doctor', '--check'],
  ]) {
    const result = run(...args);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Usage: tinfra [--verbose]');
  }
});

it('the test that asks for a service with a missing executable fails before it starts', () => {
  const result = run('test', '--runner=node:test', 'bad.test.mjs');
  expect(result.status).toBe(2);
  expect(result.stdout + result.stderr).toContain(
    'bad needs `no-such-binary-xyz` in PATH → install it',
  );
  expect(existsSync(marker())).toBe(false);
});
