import { external } from '../../../../src/infrastructure';
import { assert, expect, it, vi } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';
import type { Runner } from '../../../../src/runtime/environment';

const t = tinfra.bind('db', external({ url: 'postgres://db' }));

/** A runner that records its calls and runs the file by hand, like a real one does. */
type Body = (context?: { readonly signal?: AbortSignal }) => unknown;

function fake(connection?: string) {
  const tests: { name: string; options: object; fn: Body; kind: string }[] = [];
  const hooks: { after?: () => unknown } = {};
  const declare = (kind: string) => (name: string, options: object, fn: Body) => {
    tests.push({ name, options, fn, kind });
  };
  const runner: Runner<{ timeout?: number }> = {
    test: Object.assign(declare('test'), { skip: declare('skip'), only: declare('only') }),
    afterAll: (fn) => (hooks.after = fn),
    connection: () => connection,
  };
  return { runner, tests, hooks };
}

it('opens only what the declared tests need, once per file, and hands each test its values', async () => {
  const shared = tinfra.bind('db', external({ url: 'postgres://shared' }));
  await using host = await shared.runtime.host();
  const { runner, tests, hooks } = fake(host.connection);
  const test = t.bind('unused', external({ url: 'http://skipped' })).test(runner);
  const seen: unknown[] = [];
  test('a', { needs: ['db'], timeout: 5 }, (values) => seen.push(values.db.url));
  test.skip('b', { needs: ['unused'] }, () => {});
  expect(tests.map((entry) => [entry.name, entry.kind])).toEqual([
    ['a', 'test'],
    ['b', 'skip'],
  ]);
  expect(tests[0]?.options).toMatchObject({ timeout: 5 });
  await tests[0]?.fn();
  await hooks.after?.();
  expect(seen).toEqual(['postgres://shared']);
});

it('passes the signal of the runner on, or one that never aborts', async () => {
  const { runner, tests } = fake();
  const test = t.test(runner);
  const seen: AbortSignal[] = [];
  test('explicit', { needs: ['db'] }, (_, { signal }) => seen.push(signal));
  test('inferred', ({ db: _db }, { signal }) => seen.push(signal));
  const { signal } = new AbortController();
  for (const { fn } of tests) await fn({ signal });
  expect(seen).toEqual([signal, signal]);
  for (const { fn } of tests) await fn();
  expect(seen.slice(2).map(({ aborted }) => aborted)).toEqual([false, false]);
});

it('acquires what its tests need itself when no run started the file', async () => {
  const { runner, tests, hooks } = fake();
  const seen: string[] = [];
  t.test(runner)('a', { needs: ['db'] }, ({ db }) => seen.push(db.url));
  await tests[0]?.fn();
  await hooks.after?.();
  expect(seen).toEqual(['postgres://db']);
});

it.each([
  ['with needs', { needs: ['db'] }],
  ['without needs', {}],
] as const)(
  'acquires nothing %s when `tinfra test` started the file without a connection',
  async (_name, options) => {
    const log: string[] = [];
    const db = external({ url: 'postgres://db' });
    const watched = tinfra.bind('db', db, {
      client: () => {
        log.push('opened');
        return Promise.resolve({});
      },
    });
    const { runner, tests } = fake();
    const test = watched.test(runner);
    if ('needs' in options) test('a', { needs: ['db'] }, () => {});
    else
      test('a', { needs: [] }, async (_, { get }) => {
        await get('db');
      });
    vi.stubEnv('TINFRA_OUTPUT_PROJECT', '/project');
    try {
      await expect(async () => tests[0]?.fn()).rejects.toMatchObject({ code: 'missing_resource' });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(log).toEqual([]);
  },
);

it('releases the test scope when the body fails', async () => {
  const closed: string[] = [];
  const { runner, tests } = fake();
  const withValue = t.value(
    'conn',
    () => ({ [Symbol.asyncDispose]: async () => void closed.push('conn') }),
    { scope: 'test', needs: ['db'] },
  );
  withValue.test(runner)('a', { needs: ['conn'] }, () => {
    throw new Error('boom');
  });
  await expect(async () => tests[0]?.fn()).rejects.toThrow('boom');
  expect(closed).toEqual(['conn']);
});

it('opens the resources of tests declared after the first one: nothing is opened before a test runs', async () => {
  const two = t.bind('cache', external({ url: 'redis://cache' }));
  const { runner, tests } = fake();
  const test = two.test(runner);
  const seen: string[] = [];
  test('first', { needs: ['db'] }, ({ db }) => seen.push(db.url));
  test('second', { needs: ['cache'] }, ({ cache }) => seen.push(cache.url));
  await tests[0]?.fn();
  await tests[1]?.fn();
  expect(seen).toEqual(['postgres://db', 'redis://cache']);
});

it('reuses values across requests of `get` and disposes them after a failure', async () => {
  const { runner, tests } = fake();
  const closed: object[] = [];
  const local = t.value('conn', ({ db }) => ({ db }), {
    scope: 'test',
    needs: ['db'],
    dispose: (value) => {
      closed.push(value);
    },
  });
  let saved: object | undefined;
  local.test(runner)('a', { needs: [] }, async (_, { get }) => {
    const connection = await get('conn');
    const [db, reused] = await get(['db', 'conn']);
    expect(db).toBe(connection.db);
    expect(reused).toBe(connection);
    saved = connection;
    throw new Error('test failure');
  });
  await expect(async () => tests[0]?.fn()).rejects.toThrow('test failure');
  expect(closed).toEqual([saved]);
});

it('reuses a test-scoped factory client across requests of `get`', async () => {
  const { runner, tests } = fake();
  let created = 0;
  const closed: number[] = [];
  const project = t.bind('site', external({ url: 'u' }), {
    clientScope: 'test',
    client: async () => {
      const id = ++created;
      return { id, [Symbol.asyncDispose]: async () => void closed.push(id) };
    },
  });
  project.test(runner)('a', { needs: [] }, async (_, { get }) => {
    const site = await get('site');
    const [db, again] = await get(['db', 'site']);
    expect(db.url).toBe('postgres://db');
    expect(again.client).toBe(site.client);
  });
  await tests[0]?.fn();
  expect(created).toBe(1);
  expect(closed).toEqual([1]);
});

/** `leak` fails to release; `slow` needs it and interrupts the stack that is opening it. */
function leaky(releaseFails = true) {
  const failed = { body: new Error('body'), release: new Error('release') };
  const interrupt = new AbortController();
  const project = t
    .value('leak', () => ({}), {
      scope: 'test',
      needs: ['db'],
      dispose: () => {
        if (releaseFails) throw failed.release;
      },
    })
    .value(
      'slow',
      () => {
        interrupt.abort(failed.body);
        return {};
      },
      { scope: 'test', needs: ['leak'] },
    );
  return { project, failed, signal: interrupt.signal };
}

type Project = ReturnType<typeof leaky>['project'];

function declared(project: Project, needs: boolean, body: () => unknown) {
  const { runner, tests } = fake();
  if (needs) project.test(runner)('a', { needs: ['leak'] }, body);
  else
    project.test(runner)('a', { needs: [] }, async (_, { get }) => {
      await get('leak');
      await body();
    });
  return async () => tests[0]?.fn();
}

type Path = [name: string, execute: (project: Project, body: () => unknown) => Promise<unknown>];

const paths: Path[] = [
  ['a test with needs', (project, body) => declared(project, true, body)()],
  ['a test that asks `get`', (project, body) => declared(project, false, body)()],
  ['run', (project, body) => project.run({ needs: ['leak'] }, body)],
];

const caught = (running: Promise<unknown>): Promise<unknown> =>
  running.then(
    () => new Error('it passed'),
    (error: unknown) => error,
  );

it.each(paths)('keeps the error of the body when %s also fails to clean up', async (_, execute) => {
  const { project } = leaky();
  const cleanup = await caught(execute(project, () => 1));
  for (const thrown of [new Error('boom'), undefined]) {
    const error = await caught(
      execute(project, () => {
        throw thrown;
      }),
    );
    assert(error instanceof AggregateError);
    expect(error.message).toBe('Execution and cleanup failed');
    expect(error.errors).toHaveLength(2);
    expect(error.errors[0]).toBe(thrown);
    expect(error.cause).toBe(thrown);
    expect(error.errors[1]).toEqual(cleanup);
  }
});

it.each(paths)('throws the only error unchanged in %s', async (_, execute) => {
  const { project, failed } = leaky();
  expect(await caught(execute(project, () => 1))).toBe(failed.release);
  const body = () => {
    throw failed.body;
  };
  expect(await caught(execute(leaky(false).project, body))).toBe(failed.body);
});

it('keeps the interrupt of a stack that was opening when it also fails to clean up', async () => {
  const { project, failed, signal } = leaky();
  const error = await caught(project.run({ needs: ['slow'], signal }, () => 1));
  assert(error instanceof AggregateError);
  expect(error.message).toBe('Execution and cleanup failed');
  expect(error.errors).toHaveLength(2);
  expect(error.errors[0]).toBe(failed.body);
  expect(error.errors[1]).toBe(failed.release);
});
