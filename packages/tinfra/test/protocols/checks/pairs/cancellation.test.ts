import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it, onTestFinished } from 'vitest';

const built = (entry: string) => pathToFileURL(resolve('packages/tinfra/dist', entry)).href;

/**
 * A test of the runner that times out while a check is still running. The check rejects after the
 * test has ended, so a hook of the file waits for it and writes down how it ended.
 */
const fixture = (runner: string, name: string) => `
import { writeFileSync } from 'node:fs';
import { check, CheckError } from '${built('protocols/checks/public/index.js')}';
import { ${name} as runner } from '${built(`runtime/execution/runners/${runner}/index.js`)}';

let outcome = Promise.resolve('the check did not start');
const slow = () => new Promise((done) => setTimeout(done, 500));
runner.test('a team', { timeout: 200 }, ({ signal }) => {
  const checked = check.concurrency({ signal, run: { ana: slow, leo: slow }, read: () => 0 });
  outcome = checked.then(
    () => 'passed',
    (error) => (error === signal.reason && !CheckError.is(error) ? 'cancelled' : String(error)),
  );
  return checked;
});
runner.afterAll(async () => writeFileSync('outcome', await outcome), 5000);
`;

it.each([
  ['node', 'nodeTest', 'node', ['--test', './team.test.mjs']],
  ['vitest', 'vitest', 'node', [resolve('node_modules/vitest/vitest.mjs'), 'run', '--root', '.']],
  ['bun', 'bunTest', 'bun', ['test', './team.test.mjs']],
])(
  'ends check.concurrency as a cancellation when the %s runner aborts its test',
  async (runner, name, command, args) => {
    const root = await mkdtemp(join(tmpdir(), 'tinfra-check-cancel-'));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    await writeFile(join(root, 'team.test.mjs'), fixture(runner, name));
    const { status } = spawnSync(command, args, { cwd: root, timeout: 20_000 });
    expect(status).toBe(1);
    await expect(readFile(join(root, 'outcome'), 'utf8')).resolves.toBe('cancelled');
  },
  30_000,
);
