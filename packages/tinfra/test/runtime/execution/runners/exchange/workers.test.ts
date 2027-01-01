import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Schema } from 'effect';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { askHost, serveRun } from '../../../../../src/runtime/execution/runners/exchange';
import { growingHost } from '../../../../../src/runtime/environment/core/scopes';
import { fixture } from './project';
import { gone, json, start, starts } from './spawn';

const values = Schema.Record(Schema.String, Schema.String);
const report = json(
  Schema.Struct({
    outputs: Schema.Record(Schema.String, values),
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
  expect(first.outputs.api).toEqual(second.outputs.api);
  expect(first.own).not.toBe(second.own);
  expect(first.who).not.toBe(second.who);
  // What starts per test is only a name to the host, and what nobody asked for is not told.
  expect(first.outputs.own).toEqual({});
  expect(Object.keys(first.outputs).toSorted()).toEqual(['api', 'own']);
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
  const { state } = fixture(dir, 500);
  await using host = await serveRun(growingHost(state, undefined));
  const impatient = new AbortController();
  const abandoned = askHost(host.connection, ['api'], { signal: impatient.signal });
  const patient = askHost(host.connection, ['api']);
  setTimeout(() => impatient.abort(new Error('no longer needed')), 100);
  await expect(abandoned).rejects.toThrow('no longer needed');
  await expect(patient).resolves.toHaveProperty('api.url');
  expect(await starts(join(dir, 'api'))).toHaveLength(1);
}, 60_000);

it('releases everything when the run is cancelled, also what is still starting', async () => {
  const { state } = fixture(dir, 60_000);
  const run = new AbortController();
  await using host = await serveRun(growingHost(state, undefined), { signal: run.signal });
  const waiting = askHost(host.connection, ['api']);
  const rejected = expect(waiting).rejects.toHaveProperty('code');
  while ((await starts(join(dir, 'api'))).length === 0)
    await new Promise((done) => setTimeout(done, 20));
  run.abort();
  await rejected;
  await host.close();
  await gone((await starts(join(dir, 'api'))).map(({ pid }) => pid));
  await expect(askHost(host.connection, ['api'])).rejects.toThrow('not reachable');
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
