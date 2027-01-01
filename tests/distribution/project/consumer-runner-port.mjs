import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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

const checks = conformance.runner({
  adapter: { from: new URL('./own-runner.mjs', import.meta.url).href, name: 'ownRunner' },
  run: async ({ files, ...run }) =>
    (await Promise.all(files.map((file) => worker(file, run)))).every(Boolean),
});
assert.equal(checks.length, 4);
for (const check of checks) await check.run();
