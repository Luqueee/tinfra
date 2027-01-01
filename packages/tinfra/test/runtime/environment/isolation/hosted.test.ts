import { expect, it } from 'vitest';
import { ref } from '../../../../src';
import type { Ref, Resource } from '../../../../src';
import type { Isolation } from '../../../../src/runtime';
import { tinfra } from '../../../../src/runtime/environment';

/** A resource that records in `log` that it started. */
function recorded(log: string[], name: string, inputs: Resource['inputs'] = {}) {
  return {
    kind: 'service',
    config: {},
    inputs,
    provider: {
      kind: 'service',
      ownership: 'owned' as const,
      outputs: ['url'],
      async acquire() {
        log.push(name);
        return { outputs: { url: name }, ready: async () => {}, release: async () => {} };
      },
    },
  } satisfies Resource<{ url: string }>;
}

const uses = (log: string[], url: Ref<'url'>) => recorded(log, 'api', { DB: url });

/** A runner that keeps the one test and the hook of a file, to run them by hand. */
function manual(connection: string) {
  const kept: (() => unknown)[] = [];
  const test = (_: string, __: object, body: () => unknown) => void kept.unshift(body);
  const runner = {
    test: Object.assign(test, { skip: test, only: test }),
    afterAll: (end: () => unknown) => void kept.push(end),
    connection: () => connection,
  };
  const run = async () => {
    for (const step of kept) await step();
  };
  return { runner, run };
}

it('asks the host for nothing when the plan of a worker is refused', async () => {
  const log: string[] = [];
  const copies: Isolation = {
    prepare: async (outputs) => ({ outputs, release: async () => {} }),
    fork: async (outputs) => ({ outputs, release: async () => {} }),
  };
  const t = tinfra
    .bind('db', { ...recorded(log, 'db'), isolation: copies }, { isolate: 'test' })
    .bind('api', ({ db }) => uses(log, ref(db, 'url')))
    .value('seed', ({ api }) => api.url, { scope: 'suite', needs: ['api'] });
  const host = await t.runtime.host();
  const { connection } = host;
  await expect(t.runtime.session(['seed'], { connection })).rejects.toMatchObject({
    code: 'scope_violation',
  });
  expect(log).toEqual([]);
  await host.close();
});

it('asks a worker only for the executables of what it starts itself', async () => {
  const log: string[] = [];
  const project = (shared: Resource<{ url: string }>) =>
    tinfra
      .bind('db', shared)
      .bind('api', ({ db }) => ({ ...uses(log, ref(db, 'url')), fresh: 'test' as const }));
  const host = await project(recorded(log, 'db')).runtime.host();
  const absent = { ...recorded(log, 'db'), missing: () => [{ bin: 'absent-in-the-worker' }] };
  const { connection } = host;
  const { runner, run } = manual(connection);
  project(absent).test(runner)('uses the service', { needs: [] }, async (_, { get }) => {
    await get('api');
  });
  await run();
  await host.close();
  // The worker borrowed the database of the host and started only its own service.
  expect(log).toEqual(['db', 'api']);
});
