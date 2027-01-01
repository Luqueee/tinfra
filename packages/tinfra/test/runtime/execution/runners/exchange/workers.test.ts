import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Schema } from 'effect';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { askHost, serveRun } from '../../../../../src/runtime/execution/runners/exchange';
import { growingHost } from '../../../../../src/runtime/environment/core/scopes';
import { fixture } from './project';
import { gone, json, start, starts, stopAll, until } from './spawn';

const report = json(
  Schema.Struct({
    who: Schema.Number,
    api: Schema.Number,
    own: Schema.Number,
  }),
);
const secrets = json(Schema.Struct({ token: Schema.String }));

let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tinfra-exchange-'));
});
afterEach(async () => {
  await stopAll();
  await rm(dir, { recursive: true, force: true });
});

it('shares a service between two worker processes, which keep the rest to themselves', async () => {
  const { state } = fixture(dir);
  await using host = await serveRun(growingHost(state, undefined));
  const workers = [start('worker.ts', dir), start('worker.ts', dir)];
  for (const { child } of workers) child.stdin.write(`${host.connection}\n`);
  const reports = workers.map(async ({ line }) => report(await line()));
  const [first, second] = await Promise.all(reports);
  if (!first || !second) throw new Error('Two workers report');
  expect(first.api).toBe(second.api);
  expect(first.own).not.toBe(second.own);
  expect(first.who).not.toBe(second.who);
  const api = await starts(join(dir, 'api'));
  const own = await starts(join(dir, 'own'));
  expect(api.map(({ pid }) => pid)).toEqual([first.api]);
  expect(own).toHaveLength(2);
  // Neither the services of the host nor those of a worker inherit the connection.
  const { token } = secrets(host.connection);
  expect(JSON.stringify([api, own])).not.toContain(token);

  for (const { child } of workers) child.stdin.end('done\n');
  expect(await Promise.all(workers.map(({ exited }) => exited))).toEqual([0, 0]);
  await gone([first.own, second.own]);
  await host.close();
  await gone([first.api]);
}, 60_000);

it('goes on starting what an abandoned request asked for, for whoever else waits', async () => {
  const { state } = fixture(dir, 2_000);
  const grown = growingHost(state, undefined);
  const acquire = vi.fn((names: readonly string[]) => grown.acquire(names));
  await using host = await serveRun({ ...grown, acquire });
  const impatient = new AbortController();
  let settled = false;
  const abandoned = askHost(host.connection, ['api'], { signal: impatient.signal }).finally(
    () => (settled = true),
  );
  const rejected = expect(abandoned).rejects.toThrow('no longer needed');
  await until(async () => settled || (await starts(join(dir, 'api'))).length > 0);
  const patient = askHost(host.connection, ['api']);
  await until(() => acquire.mock.calls.length === 2);
  expect(settled).toBe(false);
  impatient.abort(new Error('no longer needed'));
  await rejected;
  await expect(patient).resolves.toHaveProperty('api.url');
  expect(await starts(join(dir, 'api'))).toHaveLength(1);
}, 60_000);

it('releases everything when the run is cancelled, also what is still starting', async () => {
  const { state } = fixture(dir, 60_000);
  const run = new AbortController();
  await using host = await serveRun(growingHost(state, undefined), { signal: run.signal });
  let settled = false;
  const waiting = askHost(host.connection, ['api']).finally(() => (settled = true));
  const rejected = expect(waiting).rejects.toHaveProperty('code');
  await until(async () => settled || (await starts(join(dir, 'api'))).length > 0);
  expect(settled).toBe(false);
  run.abort();
  await rejected;
  // The cancellation alone stops both: nothing here closes the host first.
  await gone((await starts(join(dir, 'api'))).map(({ pid }) => pid));
  await until(() =>
    askHost(host.connection, ['api']).then(
      () => false,
      (error: unknown) => String(error).includes('not reachable'),
    ),
  );
}, 60_000);

it('releases the rest at once when a shared resource dies', async () => {
  const { state } = fixture(dir);
  const host = growingHost(state, undefined);
  try {
    await host.acquire(['api', 'db']);
    const pids = async (name: string) => (await starts(join(dir, name))).map(({ pid }) => pid);
    for (const pid of await pids('api')) process.kill(pid, 'SIGKILL');
    await gone(await pids('db'));
    await expect(host.close()).rejects.toThrow('Resource api failed');
  } finally {
    await host.close().catch(() => {});
  }
}, 60_000);

it('fails a worker with the cause when a shared service dies, and starts no second one', async () => {
  const { state, project } = fixture(dir);
  const host = await serveRun(growingHost(state, undefined));
  try {
    const session = await project.runtime.session(['api'], { connection: host.connection });
    const [started] = await starts(join(dir, 'api'));
    if (!started) throw new Error('The host started the service');
    process.kill(started.pid, 'SIGKILL');
    await until(() =>
      session.test(['api']).then(
        async (test) => {
          await test.close();
          return false;
        },
        (error: unknown) => String(error).includes('Resource api failed'),
      ),
    );
    await expect(session.close()).rejects.toThrow('Resource api failed');
    await expect(host.close()).rejects.toThrow('Resource api failed');
    expect(await starts(join(dir, 'api'))).toHaveLength(1);
  } finally {
    await host.close().catch(() => {});
  }
}, 60_000);

it('tells an attached worker that the host is gone', async () => {
  const { project } = fixture(dir);
  const host = start('host.ts', dir);
  const session = await project.runtime.session(['api'], { connection: await host.line() });
  host.child.kill('SIGKILL');
  await host.exited;
  await until(() =>
    session.test(['api']).then(
      async (test) => {
        await test.close();
        return false;
      },
      (error: unknown) => String(error).includes('not reachable'),
    ),
  );
  await expect(session.close()).rejects.toThrow('not reachable');
  expect(await starts(join(dir, 'api'))).toHaveLength(1);
}, 60_000);

it('leaves no service behind when the host dies, and starts no other host', async () => {
  const host = start('host.ts', dir);
  const connection = await host.line();
  await askHost(connection, ['api']);
  const pids = (await starts(join(dir, 'api'))).map(({ pid }) => pid);
  host.child.kill('SIGKILL');
  await host.exited;
  await gone(pids);
  await expect(askHost(connection, ['api'])).rejects.toThrow('not reachable');
  expect(await starts(join(dir, 'api'))).toHaveLength(1);
}, 60_000);
