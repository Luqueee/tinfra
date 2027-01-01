import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { conformance } from 'tinfra/adapters';

/** Runs `command` in `cwd` and answers whether it succeeded. */
function succeeds(
  [command, ...args]: readonly [string, ...string[]],
  cwd: string,
  options: { readonly signal: AbortSignal; readonly env?: NodeJS.ProcessEnv },
) {
  return new Promise<boolean>((done, fail) => {
    const child = spawn(command, args, { cwd, stdio: 'ignore', ...options });
    child.once('error', fail);
    child.once('close', (code) => done(code === 0));
  });
}

type Run = Parameters<typeof conformance.runner>[0]['run'];

// Each hands the connection over as its launcher in `tinfra test` does.
const vitest: Run = async ({ cwd, connection, signal }) => {
  await writeFile(
    join(cwd, 'setup.mjs'),
    `export default (project) => project.provide('tinfraConnection', ${JSON.stringify(connection)});\n`,
  );
  await writeFile(
    join(cwd, 'vitest.config.mjs'),
    "export default { test: { include: ['*.test.mjs'], globalSetup: './setup.mjs' } };\n",
  );
  const bin = resolve('node_modules/.bin/vitest');
  return succeeds([bin, 'run', '--root', '.'], cwd, { signal });
};

const node: Run = ({ cwd, files, connection, signal }) =>
  succeeds(['node', '--test', ...files], cwd, {
    signal,
    env: { ...process.env, TINFRA_CONNECTION: connection },
  });

const bun: Run = async ({ cwd, files, connection, signal }) => {
  const value = JSON.stringify(connection);
  await writeFile(
    join(cwd, 'preload.mjs'),
    `globalThis[Symbol.for('tinfra.connection')] = ${value};\n`,
  );
  return succeeds(['bun', 'test', '--isolate', '--preload', './preload.mjs', ...files], cwd, {
    signal,
  });
};

describe.each([
  ['vitest', 'tinfra/vitest', 'vitest', vitest],
  ['node:test', 'tinfra/node-test', 'nodeTest', node],
  ['bun:test', 'tinfra/bun-test', 'bunTest', bun],
] as const)('%s adapter', (_, from, name, run) => {
  for (const check of conformance.runner({ adapter: { from, name }, run }))
    it(check.name, () => check.run(), 90_000);
});

const owning = 'runs each file in a scope of its own and releases it after its last test';
const failingTest = 'fails the run when a test fails';
const failingRelease = 'fails the run when a release fails';
const sharing = 'attaches the files of a run to its host, which they share';
// A run that never ends is stopped sooner than the suite would, to keep the table quick.
const brief: Run = (run) =>
  node({ ...run, signal: AbortSignal.any([run.signal, AbortSignal.timeout(20_000)]) });
const broken = pathToFileURL(resolve(import.meta.dirname, 'fixtures/broken-runners.ts')).href;

it.each([
  ['ignoresConnection', [sharing]],
  // Its files never leave the host of a run, so that run never ends either.
  ['neverReleases', [owning, failingRelease, sharing]],
  ['swallowsReleaseFailure', [failingRelease]],
  ['swallowsTestFailure', [failingTest]],
  ['runsSkipped', [owning]],
])(
  'rejects an adapter that %s, in the checks that own the defect',
  async (name, expected) => {
    const checks = conformance.runner({ adapter: { from: broken, name }, run: brief });
    const results = await Promise.allSettled(checks.map((check) => check.run()));
    expect(
      checks.flatMap((check, index) => (results[index]?.status === 'rejected' ? [check.name] : [])),
    ).toEqual(expected);
  },
  150_000,
);
