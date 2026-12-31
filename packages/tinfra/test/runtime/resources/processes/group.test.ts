import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect } from 'effect';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { withSession } from '../../../../src/runtime/execution';
import { service } from '../../../../src/runtime/resources/processes';
import { spawnService, stopService } from '../../../../src/runtime/resources/processes/child';

let dir = '';
beforeAll(async () => void (dir = await mkdtemp(join(tmpdir(), 'tinfra-group-'))));
afterAll(() => rm(dir, { recursive: true, force: true }));

it('refuses a working directory that does not exist, naming it', () => {
  const missing = join(dir, 'not-built');
  expect(() =>
    spawnService({ cwd: missing, command: [process.execPath, '-e', ''], ready: { type: 'tcp' } }),
  ).toThrow(`Service working directory does not exist: ${missing}`);
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function gone(pid: number): Promise<boolean> {
  for (let waited = 0; waited < 2000; waited += 25) {
    if (!alive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return !alive(pid);
}

// A launcher, like `npm run` or `make run`: it starts the real server as a child.
const launcher = (file: string, options: string) => `
const { spawn } = require('node:child_process');
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit'${options} });
require('node:fs').writeFileSync(${JSON.stringify(file)}, String(child.pid));
const server = require('node:http').createServer((q, r) => r.end('ok')).listen(0, '127.0.0.1', () =>
  console.log('TINFRA_READY http://127.0.0.1:' + server.address().port));
`;

describe('stopping a service', () => {
  it('stops what the launcher started too', async () => {
    const file = join(dir, 'server.pid');
    const api = service({
      command: [process.execPath, '-e', launcher(file, '')],
      ready: { type: 'tcp', timeoutMs: 3000 },
    });
    await withSession({ api }, async () => {});
    expect(await gone(Number(await readFile(file, 'utf8')))).toBe(true);
  });

  it('closes the output a descendant that left the group still holds', async () => {
    const file = join(dir, 'escaped.pid');
    const child = spawnService({
      cwd: dir,
      command: [process.execPath, '-e', launcher(file, ', detached: true')],
      ready: { type: 'tcp' },
    });
    await child.marker;
    await Effect.runPromise(stopService(child));
    expect(child.process.stdout?.destroyed).toBe(true);
    process.kill(Number(await readFile(file, 'utf8')), 'SIGKILL');
  });

  it('stops the service group when its owner is killed', async () => {
    const pidFile = join(dir, 'orphan.pid');
    // The built package, as a user's process loads it: by its own name, from its folder.
    const script = `
Promise.all([import('tinfra'), import('tinfra/resources')]).then(
  async ([{ withSession }, { service }]) => {
    const api = service({
      cwd: ${JSON.stringify(dir)},
      command: [process.execPath, '-e', ${JSON.stringify(launcher(pidFile, ''))}],
      ready: { type: 'tcp' },
    });
    await withSession({ api }, async () => {
      process.stdout.write('ready');
      await new Promise(() => setInterval(() => {}, 1000));
    });
  },
);
`;
    const owner = spawn(process.execPath, ['-e', script], {
      cwd: join(import.meta.dirname, '../../../..'),
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = once(owner, 'exit');
    let server: number | undefined;
    try {
      const state = await Promise.race([once(owner.stdout, 'data'), exited]);
      expect(String(state[0])).toBe('ready');
      server = Number(await readFile(pidFile, 'utf8'));
      expect(alive(server)).toBe(true);
      owner.kill('SIGKILL');
      expect(await exited).toEqual([null, 'SIGKILL']);
      expect(await gone(server)).toBe(true);
    } finally {
      if (owner.exitCode === null && owner.signalCode === null) owner.kill('SIGKILL');
      if (server !== undefined && alive(server)) process.kill(server, 'SIGKILL');
    }
  });
});

/** Starts a process that answers `SIGTERM` with `onTerm`, and waits until it listens for it. */
async function listening(name: string, onTerm: string) {
  const file = join(dir, name);
  const script = `
const fs = require('node:fs');
process.on('SIGTERM', () => { ${onTerm} });
fs.writeFileSync(${JSON.stringify(file)}, String(process.pid));
setInterval(() => {}, 1000);
`;
  const child = spawnService({
    cwd: dir,
    command: [process.execPath, '-e', script],
    ready: { type: 'tcp' },
  });
  await vi.waitFor(() => expect(existsSync(file)).toBe(true), { timeout: 5000 });
  return { child, file, pid: Number(await readFile(file, 'utf8')) };
}

describe('the grace of a process', () => {
  it('lets a cooperative one write what it holds before it exits', async () => {
    const flushed = join(dir, 'flushed');
    const { child, pid } = await listening(
      'cooperative',
      `fs.writeFileSync(${JSON.stringify(flushed)}, 'done'); process.exit(0);`,
    );
    await Effect.runPromise(stopService(child));
    expect(await readFile(flushed, 'utf8')).toBe('done');
    expect(await gone(pid)).toBe(true);
  });

  it.each([
    ['already passed', () => AbortSignal.abort()],
    ['passes meanwhile', () => AbortSignal.timeout(100)],
  ])('kills a stubborn one when the deadline has %s', async (name, deadline) => {
    const { child, pid } = await listening(name, '');
    const began = performance.now();
    await Effect.runPromise(stopService(child, deadline()));
    expect(performance.now() - began).toBeLessThan(5000);
    expect(await gone(pid)).toBe(true);
  });
});
