import { external } from '../../../src/infrastructure';
import { assert, expect, it, vi } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import type { Runner, TestContext } from '../../../src/runtime/environment';

const t = tinfra.bind('db', external({ url: 'postgres://db' }));

/** A runner that records its calls and runs the file by hand, like a real one does. */
type Body = (context?: Partial<TestContext>) => unknown;

function fake(outputs: ReturnType<Runner['outputs']>) {
  const tests: { name: string; options: object; fn: Body; kind: string }[] = [];
  const hooks: { after?: () => unknown } = {};
  const declare = (kind: string) => (name: string, options: object, fn: Body) => {
    tests.push({ name, options, fn, kind });
  };
  const runner: Runner<{ timeout?: number }> = {
    test: Object.assign(declare('test'), { skip: declare('skip'), only: declare('only') }),
    afterAll: (fn) => (hooks.after = fn),
    outputs: () => outputs,
  };
  return { runner, tests, hooks };
}

it('opens only what the declared tests need, once per file, and hands each test its values', async () => {
  const { runner, tests, hooks } = fake({ db: { url: 'postgres://shared' } });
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
  const { runner, tests } = fake({ db: { url: 'x' } });
  const test = t.test(runner);
  const seen: AbortSignal[] = [];
  test('explicit', { needs: ['db'] }, (_, { signal }) => seen.push(signal));
  test('on demand', (_, { signal }) => seen.push(signal));
  const { signal } = new AbortController();
  for (const { fn } of tests) await fn({ signal });
  expect(seen).toEqual([signal, signal]);
  for (const { fn } of tests) await fn();
  expect(seen.slice(2).map(({ aborted }) => aborted)).toEqual([false, false]);
});

it('fails with a clear message outside tinfra test', async () => {
  const { runner, tests } = fake(undefined);
  t.test(runner)('a', { needs: ['db'] }, () => {});
  await expect(async () => tests[0]?.fn()).rejects.toThrow('tinfra test');
});

it('releases the test scope when the body fails', async () => {
  const closed: string[] = [];
  const { runner, tests } = fake({ db: { url: 'x' } });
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
  const { runner, tests } = fake({ db: { url: 'x' }, cache: { url: 'y' } });
  const test = two.test(runner);
  const seen: string[] = [];
  test('first', { needs: ['db'] }, ({ db }) => seen.push(db.url));
  test('second', { needs: ['cache'] }, ({ cache }) => seen.push(cache.url));
  await tests[0]?.fn();
  await tests[1]?.fn();
  expect(seen).toEqual(['x', 'y']);
});

it('reuses values across standalone requests and disposes them after a failure', async () => {
  const { runner, tests } = fake(undefined);
  const closed: object[] = [];
  const local = t.value('conn', ({ db }) => ({ db }), {
    scope: 'test',
    needs: ['db'],
    dispose: (value) => {
      closed.push(value);
    },
  });
  let saved: object | undefined;
  local.test(runner)('standalone', async ({ use }) => {
    const connection = await use('conn');
    const [db, reused] = await use(['db', 'conn']);
    expect(db).toBe(connection.db);
    expect(reused).toBe(connection);
    saved = connection;
    throw new Error('test failure');
  });
  await expect(async () => tests[0]?.fn()).rejects.toThrow('test failure');
  expect(closed).toEqual([saved]);
});

it('reuses a test-scoped factory client across standalone requests', async () => {
  const { runner, tests } = fake(undefined);
  let created = 0;
  const closed: number[] = [];
  const project = t.bind('site', external({ url: 'u' }), {
    clientScope: 'test',
    client: async () => {
      const id = ++created;
      return { id, [Symbol.asyncDispose]: async () => void closed.push(id) };
    },
  });
  project.test(runner)('standalone', async ({ use }) => {
    const site = await use('site');
    const [db, again] = await use(['db', 'site']);
    expect(db.url).toBe('postgres://db');
    expect(again.client).toBe(site.client);
  });
  await tests[0]?.fn();
  expect(created).toBe(1);
  expect(closed).toEqual([1]);
});

/** Records which values were built and released, to see what a stack acquires and when it lets go. */
function stackProject() {
  const events: string[] = [];
  const track = (name: string) => () => {
    events.push(`build ${name}`);
    return { name };
  };
  const dispose = (value: { name: string }) => {
    events.push(`release ${value.name}`);
  };
  const stack = tinfra
    .bind('db', external({ url: 'postgres://db' }))
    .value('dep', track('dep'), { scope: 'test', needs: ['db'], dispose })
    .value('top', track('top'), { scope: 'test', needs: ['dep'], dispose })
    .value('other', track('other'), { scope: 'test', needs: ['db'], dispose });
  return { stack, events };
}

it('acquires only the needs and what they need, and returns what the callback returns', async () => {
  const { stack, events } = stackProject();
  const result = await stack.run({ needs: ['top'] }, async (_, { get }) => {
    expect(events).toEqual(['build dep', 'build top']);
    const [db, top] = await get(['db', 'top']);
    return { url: db.url, top: top.name };
  });
  expect(result).toEqual({ url: 'postgres://db', top: 'top' });
  expect(events).toEqual(['build dep', 'build top', 'release top', 'release dep']);
});

it('acquires a binding outside the needs when get asks for it', async () => {
  const { stack, events } = stackProject();
  await stack.run({ needs: ['db'] }, async (_, { get }) => {
    expect(events).toEqual([]);
    expect((await get('other')).name).toBe('other');
  });
  expect(events).toEqual(['build other', 'release other']);
});

it('releases when the callback throws and rethrows its error', async () => {
  const { stack, events } = stackProject();
  await expect(
    stack.run({ needs: ['dep'] }, async () => {
      throw new Error('boom');
    }),
  ).rejects.toThrow('boom');
  expect(events).toEqual(['build dep', 'release dep']);
});

it('releases and rejects with the reason when the signal aborts', async () => {
  const { stack, events } = stackProject();
  const controller = new AbortController();
  let running: Promise<unknown> | undefined;
  await new Promise<void>((started) => {
    running = stack.run({ needs: ['dep'], signal: controller.signal }, () => {
      started();
      return new Promise(() => {});
    });
  });
  controller.abort(new Error('stop it'));
  await expect(running).rejects.toThrow('stop it');
  expect(events).toEqual(['build dep', 'release dep']);
});

it('does not acquire anything when the signal is already aborted', async () => {
  const { stack, events } = stackProject();
  await expect(
    stack.run({ needs: ['dep'], signal: AbortSignal.abort(new Error('early')) }, () => 1),
  ).rejects.toThrow('early');
  expect(events).toEqual([]);
});

it('keeps a started handle alive until it is disposed', async () => {
  const { stack, events } = stackProject();
  {
    await using lab = await stack.start({ needs: ['dep'] });
    expect((await lab.get('dep')).name).toBe('dep');
    expect(events).toEqual(['build dep']);
  }
  expect(events).toEqual(['build dep', 'release dep']);
});

it('releases a started handle once, however many times it is closed', async () => {
  const { stack, events } = stackProject();
  const lab = await stack.start({ needs: ['dep'] });
  await Promise.all([lab.close(), lab.close()]);
  await lab.close();
  await lab[Symbol.asyncDispose]();
  expect(events).toEqual(['build dep', 'release dep']);
  await expect(lab.get('dep')).rejects.toThrow('after its test has finished');
});

it('rejects a start that failed, with nothing left acquired', async () => {
  const { stack, events } = stackProject();
  const failing = stack.value(
    'bad',
    () => {
      throw new Error('cannot build');
    },
    { scope: 'test', needs: ['dep'] },
  );
  await expect(failing.start({ needs: ['bad'] })).rejects.toThrow('cannot build');
  expect(events).toEqual(['build dep', 'release dep']);
});

const noop = (): void => undefined;

/**
 * Records the signals sent instead of delivering them. A probe (signal 0) is not one and still
 * reaches the process: the sweep of a concurrent session asks whether other owners are alive.
 */
function killSpy(sent: (pid: number, signal: string | number | undefined) => void) {
  const probe = process.kill.bind(process);
  return vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
    if (signal === 0) return probe(pid, 0);
    sent(pid, signal);
    return true;
  });
}

/** A `slow` value that stays unbuilt until `release()`, to interrupt a stack while it is still opening. */
function slowStack() {
  const { stack, events } = stackProject();
  let release: () => void = noop;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let entered: () => void = noop;
  const building = new Promise<void>((resolve) => (entered = resolve));
  const slow = stack.value(
    'slow',
    async () => {
      events.push('building slow');
      entered();
      await gate;
      return { name: 'slow' };
    },
    { scope: 'test', needs: ['dep'], dispose: () => void events.push('release slow') },
  );
  return { slow, events, building, release };
}

it('tears down a start aborted while it is still acquiring, and rejects with the reason', async () => {
  const { slow, events, building, release } = slowStack();
  const controller = new AbortController();
  const opening = slow.start({ needs: ['slow'], signal: controller.signal });
  const outcome = expect(opening).rejects.toThrow('too slow');
  await building;
  controller.abort(new Error('too slow'));
  release();
  await outcome;
  expect(events).toEqual(['build dep', 'building slow', 'release slow', 'release dep']);
});

it('raises a signal that arrives while start is acquiring only after the teardown', async () => {
  const { slow, events, building, release } = slowStack();
  const raised: unknown[] = [];
  const kill = killSpy((pid, signal) => {
    raised.push([pid === process.pid, signal, [...events]]);
  });
  try {
    const opening = slow.start({ needs: ['slow'] });
    const outcome = expect(opening).rejects.toThrow('Interrupted by SIGTERM');
    await building;
    process.emit('SIGTERM');
    release();
    await outcome;
  } finally {
    kill.mockRestore();
  }
  expect(raised).toEqual([
    [true, 'SIGTERM', ['build dep', 'building slow', 'release slow', 'release dep']],
  ]);
});

it('closes a started handle on a signal and then raises it', async () => {
  const { stack, events } = stackProject();
  const raised: unknown[] = [];
  const kill = killSpy((pid, signal) => {
    raised.push([pid === process.pid, signal, [...events]]);
  });
  try {
    const lab = await stack.start({ needs: ['dep'] });
    process.emit('SIGTERM');
    await vi.waitFor(() => expect(raised).toHaveLength(1));
    await lab.close();
  } finally {
    kill.mockRestore();
  }
  expect(raised).toEqual([[true, 'SIGTERM', ['build dep', 'release dep']]]);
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
  const { runner, tests } = fake({ db: { url: 'x' } });
  if (needs) project.test(runner)('a', { needs: ['leak'] }, body);
  else
    project.test(runner)('a', async ({ use }) => {
      await use('leak');
      await body();
    });
  return async () => tests[0]?.fn();
}

type Path = [name: string, execute: (project: Project, body: () => unknown) => Promise<unknown>];

const paths: Path[] = [
  ['a test with needs', (project, body) => declared(project, true, body)()],
  ['a test without needs', (project, body) => declared(project, false, body)()],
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

it('acquires nothing for empty needs until get asks, and releases it on close', async () => {
  const { stack, events } = stackProject();
  const lab = await stack.start({ needs: [] });
  expect(lab.values).toEqual({});
  expect(events).toEqual([]);
  await lab.get('dep');
  await lab.close();
  expect(events).toEqual(['build dep', 'release dep']);
});

it('exposes in values the requested bindings only, the same ones get returns', async () => {
  const { stack } = stackProject();
  await using lab = await stack.start({ needs: ['top'] });
  expect(Object.keys(lab.values)).toEqual(['top']);
  expect(await lab.get('top')).toBe(lab.values.top);
  await stack.run({ needs: ['top'] }, async (values, { get }) => {
    expect(Object.keys(values)).toEqual(['top']);
    expect(await get('top')).toBe(values.top);
  });
});

it('returns a tuple in the asked order, with a repeated name built once', async () => {
  const { stack, events } = stackProject();
  await using lab = await stack.start({ needs: [] });
  const [dep, other, again] = await lab.get(['dep', 'other', 'dep']);
  expect([dep.name, other.name]).toEqual(['dep', 'other']);
  expect(again).toBe(dep);
  expect(events.filter((event) => event === 'build dep')).toHaveLength(1);
});

it('keeps bindings named like the handle apart from its methods and context', async () => {
  const named = tinfra
    .value('get', () => 'a', { scope: 'test' })
    .value('close', () => 'b', { scope: 'test' })
    .value('signal', () => 'c', { scope: 'test' })
    .value('then', () => 'd', { scope: 'test' });
  const needs = ['get', 'close', 'signal', 'then'] as const;
  const values = { get: 'a', close: 'b', signal: 'c', then: 'd' };
  await using lab = await named.start({ needs });
  expect(lab.values).toEqual(values);
  expect(await lab.get('close')).toBe('b');
  await named.run({ needs }, async (selected, context) => {
    expect(selected).toEqual(values);
    expect(context.signal.aborted).toBe(false);
    expect(await context.get('signal')).toBe('c');
  });
});

it('keeps what the callback returns or throws, falsy or not', async () => {
  const { stack } = stackProject();
  expect(await stack.run({ needs: [] }, () => 0)).toBe(0);
  expect(await stack.run({ needs: [] }, async () => '')).toBe('');
  for (const thrown of [0, '', false, null, undefined]) {
    const running = stack.run({ needs: ['dep'] }, () => {
      throw thrown;
    });
    expect(await caught(running)).toBe(thrown);
  }
});

it('delivers a failed release once: leaving the scope during or after close does not', async () => {
  const refused = new Error('release');
  let releases = 0;
  const project = t.value('leak', () => ({}), {
    scope: 'test',
    needs: ['db'],
    dispose: () => {
      releases += 1;
      throw refused;
    },
  });
  {
    await using lab = await project.start({ needs: ['leak'] });
    const closing = caught(lab.close());
    await expect(lab[Symbol.asyncDispose]()).resolves.toBeUndefined();
    expect(await closing).toBe(refused);
  }
  expect(releases).toBe(1);
});
