import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Effect } from 'effect';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
    const entry = pathToFileURL(
      join(import.meta.dirname, '../../../../src/runtime/resources/processes/child.ts'),
    ).href;
    const script = `
import(${JSON.stringify(entry)}).then(async ({ spawnService }) => {
  const service = spawnService({
    cwd: ${JSON.stringify(dir)},
    command: [process.execPath, '-e', ${JSON.stringify(launcher(pidFile, ''))}],
    ready: { type: 'tcp' },
  });
  await Promise.race([service.marker, service.stopped.then((error) => { throw error; })]);
  process.stdout.write('ready');
});
`;
    const owner = spawn(process.execPath, ['-e', script], {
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
