// An external runner with a host of its own, written with public names only.
import { tinfra, type SessionOutputs } from 'tinfra';
import type { Runner, RunnerTest } from 'tinfra/adapters';
import type { Host } from 'tinfra/project';
import { external } from 'tinfra/resources';
import { expectTypeOf } from 'vitest';

const project = tinfra
  .bind('db', external({ url: '' }))
  .bind('queue', external({ topic: '' }))
  .value('users', ({ db }) => ({ source: db.url }), { scope: 'test', needs: ['db'] });

// The runner's own code: its test function, its channel between processes and how it validates it.
declare const test: RunnerTest<object>;
declare const afterAll: Runner['afterAll'];
declare function decode(received: string): SessionOutputs;
const runner = (outputs: Runner['outputs']): Runner => ({
  test: Object.assign(test, { skip: test, only: test }),
  afterAll,
  outputs,
});

// The host acquires once and serializes its connection; `spawn` starts one worker process with it.
export async function host(spawn: (connection: string) => Promise<void>): Promise<void> {
  await using owner: Host = await project.runtime.host();
  const connection = JSON.stringify(owner.outputs);
  await Promise.all([spawn(connection), spawn(connection)]);
}

// A worker loads the project again: all it gets from the host is the string.
function worker(received: string): void {
  const attached = project.test(runner(() => decode(received)));
  attached('reads', { needs: ['db', 'users'] }, (values, { signal }) => {
    expectTypeOf(values.db).toEqualTypeOf<{ readonly url: string }>();
    expectTypeOf(values.users).toEqualTypeOf<{ source: string }>();
    expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
    // A test gets only what it asks for.
    expectTypeOf(values).not.toHaveProperty('queue');
  });
}
export function workers(first: string, second: string): void {
  worker(first);
  worker(second);
}

// Without a host there is no connection, and a test asks for what it uses.
// shortcut: with `needs` such a test fails at run time today, block 3 gives each file its own.
const direct = project.test(runner(() => undefined));
direct('reads', async ({ use }) => {
  expectTypeOf(await use('db')).toEqualTypeOf<{ readonly url: string }>();
});

// @ts-expect-error -- the serialized string is not a connection until the runner validates it
runner(() => JSON.stringify({}));
declare const owned: Host;
// @ts-expect-error -- the host itself is not its connection: `outputs` is
runner(() => owned);
// @ts-expect-error -- outputs are strings: a number is not one
runner(() => ({ db: { port: 5432 } }));
// @ts-expect-error -- a live client cannot cross a process
runner(() => ({ db: { query: () => Promise.resolve([]) } }));
