// An external runner with a host of its own, written with public names only.
import { tinfra } from 'tinfra';
import type { Runner, RunnerTest } from 'tinfra/adapters';
import type { Host } from 'tinfra/project';
import { external } from 'tinfra/resources';
import { expectTypeOf } from 'vitest';

const project = tinfra
  .bind('db', external({ url: '' }))
  .bind('queue', external({ topic: '' }))
  .value('users', ({ db }) => ({ source: db.url }), { scope: 'test', needs: ['db'] });

// The runner's own code: its test function and its channel between processes.
declare const test: RunnerTest<object>;
declare const afterAll: Runner['afterAll'];
const runner = (connection: Runner['connection']): Runner => ({
  test: Object.assign(test, { skip: test, only: test }),
  afterAll,
  connection,
});

// The host serves the run; `spawn` starts one worker process with its connection.
export async function host(spawn: (connection: string) => Promise<void>): Promise<void> {
  await using owner: Host = await project.runtime.host(['db', 'users'], { preload: ['db'] });
  await Promise.all([spawn(owner.connection), spawn(owner.connection)]);
}

// A worker loads the project again: all it gets from the host is the string.
function worker(received: string): void {
  const attached = project.test(runner(() => received));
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

// Without a host there is no connection: each file acquires what its own tests need.
const direct = project.test(runner(() => undefined));
direct('reads', { needs: ['db'] }, ({ db }) => {
  expectTypeOf(db).toEqualTypeOf<{ readonly url: string }>();
});
direct('asks', { needs: [] }, async (_, { get }) => {
  expectTypeOf(await get('db')).toEqualTypeOf<{ readonly url: string }>();
});

// A script attaches the same way.
export async function script(connection: string): Promise<void> {
  await using session = await project.runtime.session(['db'], { connection });
  expectTypeOf(session.values.db).toEqualTypeOf<{ readonly url: string }>();
}

declare const owned: Host;
// @ts-expect-error -- the host itself is not its connection: `connection` is
runner(() => owned);
// @ts-expect-error -- a live client cannot cross a process
runner(() => ({ db: { query: () => Promise.resolve([]) } }));
// @ts-expect-error -- the host does not give out outputs
expectTypeOf(owned.outputs);
// @ts-expect-error -- preload takes bindings of the project
void project.runtime.host(undefined, { preload: ['missing'] });
