import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { conformance } from 'tinfra/adapters';

/**
 * One process per file, all at once: the workers of this runner.
 *
 * @param {string} file
 * @param {{ cwd: string, connection?: string, signal: AbortSignal }} run
 * @returns {Promise<boolean>}
 */
const worker = (file, { cwd, connection, signal }) =>
  new Promise((done, fail) => {
    const env = { ...process.env, OWN_RUNNER_CONNECTION: connection };
    const child = spawn(process.execPath, [file], { cwd, env, signal, stdio: 'ignore' });
    child.once('error', fail);
    child.once('close', (code) => done(code === 0));
  });

/** @param {[string, ...string[]]} command */
const succeeds = ([command, ...args], { cwd, signal, env = process.env }) =>
  new Promise((done, fail) => {
    const child = spawn(command, args, { cwd, signal, env, stdio: 'ignore' });
    child.once('error', fail);
    child.once('close', (code) => done(code === 0));
  });

// The built-in adapters, each handed the connection as `tinfra test` hands it over.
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
const node = ({ cwd, files, connection, signal }) => {
  const env = { ...process.env, TINFRA_CONNECTION: connection };
  return succeeds(['node', '--test', ...files], { cwd, signal, env });
};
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
    run: async ({ files, ...run }) =>
      (await Promise.all(files.map((file) => worker(file, run)))).every(Boolean),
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
