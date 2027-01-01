import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { conformance } from 'tinfra/adapters';

/** @typedef {Parameters<typeof conformance.runner>[0]['run']} Run */

/**
 * Runs `command` and answers whether it succeeded.
 *
 * @param {[string, ...string[]]} command
 * @param {{ cwd: string, signal: AbortSignal, env?: NodeJS.ProcessEnv }} options
 * @returns {Promise<boolean>}
 */
const succeeds = ([command, ...args], { cwd, signal, env = process.env }) =>
  new Promise((done, fail) => {
    const child = spawn(command, args, { cwd, signal, env, stdio: 'ignore' });
    child.once('error', fail);
    child.once('close', (code) => done(code === 0));
  });

/**
 * One process per file, all at once: the workers of this runner.
 *
 * @type {Run}
 */
const own = async ({ cwd, files, connection, signal }) => {
  const env = { ...process.env, OWN_RUNNER_CONNECTION: connection };
  const workers = files.map((file) => succeeds([process.execPath, file], { cwd, signal, env }));
  return (await Promise.all(workers)).every(Boolean);
};

// The built-in adapters, each handed the connection as `tinfra test` hands it over.
/** @type {Run} */
const vitest = async ({ cwd, connection, signal }) => {
  const value = JSON.stringify(connection);
  await writeFile(
    resolve(cwd, 'setup.mjs'),
    `export default (project) => project.provide('tinfraConnection', ${value});\n`,
  );
  await writeFile(
    resolve(cwd, 'vitest.config.mjs'),
    "export default { test: { include: ['*.test.mjs'], globalSetup: './setup.mjs' } };\n",
  );
  return succeeds([resolve('node_modules/.bin/vitest'), 'run', '--root', '.'], { cwd, signal });
};
/** @type {Run} */
const node = ({ cwd, files, connection, signal }) => {
  const env = { ...process.env, TINFRA_CONNECTION: connection };
  return succeeds(['node', '--test', ...files], { cwd, signal, env });
};
/** @type {Run} */
const bun = async ({ cwd, files, connection, signal }) => {
  await writeFile(
    resolve(cwd, 'preload.mjs'),
    `globalThis[Symbol.for('tinfra.connection')] = ${JSON.stringify(connection)};\n`,
  );
  const command = ['bun', 'test', '--isolate', '--preload', './preload.mjs', ...files];
  return succeeds(command, { cwd, signal });
};

const adapters = [
  {
    adapter: { from: new URL('./own-runner.mjs', import.meta.url).href, name: 'ownRunner' },
    run: own,
  },
  { adapter: { from: 'tinfra/vitest', name: 'vitest' }, run: vitest },
  { adapter: { from: 'tinfra/node-test', name: 'nodeTest' }, run: node },
  { adapter: { from: 'tinfra/bun-test', name: 'bunTest' }, run: bun },
];
for (const adapter of adapters) {
  const checks = conformance.runner(adapter);
  assert.equal(checks.length, 4);
  for (const check of checks) await check.run();
}
