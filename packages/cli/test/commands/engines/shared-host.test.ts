import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Schema } from 'effect';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { containersOf, sharedProject } from './shared-host-project';

const script = fileURLToPath(new URL('shared-host-process.ts', import.meta.url));
const report = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ database: Schema.String, rows: Schema.Array(Schema.Number) }),
  ),
);

const running = new Set<() => Promise<unknown>>();
let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tinfra-shared-host-'));
});
afterEach(async () => {
  await Promise.all([...running].map((stop) => stop()));
  running.clear();
  await rm(dir, { recursive: true, force: true });
});

function start(role: 'host' | 'worker') {
  const child = spawn('bun', [script, role], { cwd: dir });
  const exited = new Promise<number | null>((done) => child.once('close', done));
  const kill = () => {
    child.kill('SIGKILL');
    return exited;
  };
  running.add(kill);
  const errors: string[] = [];
  child.stderr.on('data', (chunk: Buffer) => errors.push(chunk.toString()));
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const line = async (): Promise<string> => {
    const next = await lines.next();
    if (next.done) throw new Error(`The ${role} ended: ${errors.join('')}`);
    return next.value;
  };
  return { child, line, exited, kill };
}

function worker(connection: string) {
  const started = start('worker');
  started.child.stdin.write(`${connection}\n`);
  return started;
}

/** Resolves once `done` answers true; fails after a minute. */
async function until(done: () => boolean): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${String(done)}`);
    await new Promise((next) => setTimeout(next, 100));
  }
}

const mine = () => containersOf(process.pid);
const migrations = () => readFile(join(dir, 'migrations'), 'utf8');

it('starts one server for two workers with private copies, also when a waiter disappears', async () => {
  await using host = await sharedProject(dir).runtime.host(['db']);
  expect(mine()).toEqual([]);
  const leaving = worker(host.connection);
  await until(() => mine().length > 0);
  await leaving.kill();
  const workers = [worker(host.connection), worker(host.connection)];
  const [first, second] = await Promise.all(workers.map(async ({ line }) => report(await line())));
  if (!first || !second) throw new Error('Two workers report');
  expect(first.database).not.toBe(second.database);
  expect([first.rows, second.rows]).toEqual(workers.map(({ child }) => [child.pid ?? 0]));
  expect(mine()).toHaveLength(1);
  expect(await migrations()).toBe('x');
  for (const { child } of workers) child.stdin.end('done\n');
  expect(await Promise.all(workers.map(({ exited }) => exited))).toEqual([0, 0]);
  await host.close();
  expect(mine()).toEqual([]);
}, 180_000);

it('starts what is preloaded before any worker asks', async () => {
  await using host = await sharedProject(dir).runtime.host(['db'], { preload: ['db'] });
  expect(mine()).toHaveLength(1);
  expect(await migrations()).toBe('x');
  await host.close();
  expect(mine()).toEqual([]);
}, 180_000);

it('removes what is still starting when the run is cancelled', async () => {
  const run = new AbortController();
  const host = await sharedProject(dir).runtime.host(['db'], { signal: run.signal });
  try {
    const waiting = worker(host.connection);
    await until(() => mine().length > 0);
    run.abort(new Error('run cancelled'));
    expect(await waiting.exited).not.toBe(0);
    await until(() => mine().length === 0);
  } finally {
    await host.close().catch(() => {});
  }
}, 180_000);

it('recovers from a host that was killed without touching another run', async () => {
  await using other = await sharedProject(dir).runtime.host(['db'], { preload: ['db'] });
  const kept = mine();
  const killed = start('host');
  await killed.line();
  const pid = killed.child.pid ?? 0;
  expect(containersOf(pid)).toHaveLength(1);
  await killed.kill();
  await until(() => containersOf(pid).length === 0);
  expect(mine()).toEqual(kept);
  const after = worker(other.connection);
  expect(report(await after.line()).rows).toEqual([after.child.pid ?? 0]);
  after.child.stdin.end('done\n');
  expect(await after.exited).toBe(0);
}, 180_000);
