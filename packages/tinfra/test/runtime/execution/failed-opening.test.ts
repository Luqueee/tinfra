import { assert, describe, expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import type { Runner } from '../../../src/runtime/environment';
import { ResourceError, withSession } from '../../../src/runtime/execution';
import { combineFailures } from '../../../src/runtime/resources';
import type { Resource } from '../../../src/runtime/resources';

const never = () => new Promise<never>(() => {});
const noop = () => {};

/** `bad` fails to open over three values that fail to release: two never answer, one refuses. */
function broken(open: () => unknown) {
  const refused = new Error('refused');
  const project = tinfra
    .configure({ cleanupTimeoutMs: 200 })
    .value('stuck', () => 1, { scope: 'session', dispose: never })
    .value('refuses', () => 2, {
      scope: 'session',
      needs: ['stuck'],
      dispose: () => {
        throw refused;
      },
    })
    .value('hangs', () => 3, { scope: 'suite', needs: ['refuses'], dispose: never })
    .value('bad', open, { scope: 'suite', needs: ['hangs'] });
  return { project, refused };
}

type Project = ReturnType<typeof broken>['project'];

/** Declares one test that needs `bad`, as a runner would; `end` is the last hook of its file. */
function inRunner(project: Project) {
  const tests: ((context?: { readonly signal?: AbortSignal }) => unknown)[] = [];
  const hooks: (() => unknown)[] = [];
  const declare = (_name: string, _options: object, fn: (typeof tests)[number]) =>
    void tests.push(fn);
  const runner: Runner = {
    test: Object.assign(declare, { skip: noop, only: noop }),
    afterAll: (fn) => void hooks.push(fn),
    connection: () => undefined,
  };
  project.test(runner)('a', { needs: ['bad'] }, noop);
  return { test: async () => tests[0]?.(), end: async () => hooks[0]?.() };
}

const paths: [string, (project: Project) => Promise<unknown>][] = [
  ['start', (project) => project.start({ needs: ['bad'] })],
  ['run', (project) => project.run({ needs: ['bad'] }, noop)],
];

const caught = (running: Promise<unknown>): Promise<unknown> =>
  running.then(
    () => new Error('it opened'),
    (error: unknown) => error,
  );

const unreleased = (name: string) => ({
  code: 'timeout',
  message: `Value "${name}" was not released within 200 ms`,
});

describe('an opening that fails, and then fails to release', () => {
  it('fails the test of a runner with the opening, and its file with the releases', async () => {
    const { project, refused } = broken(() => {
      throw 0;
    });
    const file = inRunner(project);
    expect(await caught(file.test())).toBe(0);
    const error = await caught(file.end());
    assert(error instanceof AggregateError);
    expect(error.errors).toHaveLength(3);
    expect(error.errors[0]).toMatchObject(unreleased('hangs'));
    expect(error.errors[1]).toBe(refused);
    expect(error.errors[2]).toMatchObject(unreleased('stuck'));
  });

  it.each(paths)(
    'lists the original failure first and every release after it, within one deadline, in %s',
    async (_name, execute) => {
      // A falsy value is still the failure to report.
      const { project, refused } = broken(() => {
        throw 0;
      });
      const started = performance.now();
      const error = await caught(execute(project));
      expect(performance.now() - started).toBeLessThan(380);
      assert(error instanceof AggregateError);
      expect(error.message).toBe('Execution and cleanup failed');
      expect(error.cause).toBe(0);
      expect(error.errors).toHaveLength(4);
      expect(error.errors[0]).toBe(0);
      expect(error.errors[1]).toMatchObject(unreleased('hangs'));
      expect(error.errors[2]).toBe(refused);
      expect(error.errors[3]).toMatchObject(unreleased('stuck'));
    },
  );

  it('keeps the reason of an interrupt first when `start` is stopped while opening', async () => {
    const interrupt = new AbortController();
    const reason = new Error('stop');
    const { project, refused } = broken(() => interrupt.abort(reason));
    const error = await caught(project.start({ needs: ['bad'], signal: interrupt.signal }));
    assert(error instanceof AggregateError);
    expect(error.errors[0]).toBe(reason);
    expect(error.errors).toContain(refused);
  });
});

function fakeResource(ready: () => void, released: () => void): Resource {
  return {
    kind: 'test',
    config: {},
    inputs: {},
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: [],
      acquire: async () => ({
        outputs: {},
        ready: async () => ready(),
        release: async () => released(),
      }),
    },
  };
}

/** A resource whose start is stopped by `stop`, over one that is released or `refused`. */
function stoppedWhileStarting(stop: () => void, release: () => void) {
  const up = fakeResource(noop, release);
  return tinfra.bind('up', up).bind('starting', { ...fakeResource(stop, noop), dependsOn: [up] });
}

type Stoppable = ReturnType<typeof stoppedWhileStarting>;

const stopped: [string, (project: Stoppable, signal: AbortSignal) => Promise<unknown>][] = [
  ['start', (project, signal) => project.start({ needs: ['starting'], signal })],
  ['session', (project, signal) => project.runtime.session(['starting'], { signal })],
  ['run', (project, signal) => project.run({ needs: ['starting'], signal }, noop)],
];

// Reasons compared by value: neither may be listed again by each step that passes it on.
const reasons = ['stop', Number.NaN].flatMap((reason) =>
  [false, true].map((fails) => ({ reason, fails })),
);

describe.each(stopped)('`%s` stopped while a resource starts', (_name, open) => {
  it.each(reasons)('rejects with $reason once, a release failing: $fails', async (row) => {
    const { reason, fails } = row;
    const interrupt = new AbortController();
    const refused = new Error('refused');
    const project = stoppedWhileStarting(
      () => interrupt.abort(reason),
      () => {
        if (fails) throw refused;
      },
    );
    const error = await caught(open(project, interrupt.signal));
    if (!fails) return expect(error).toBe(reason);
    assert(error instanceof AggregateError);
    expect(error.errors).toHaveLength(2);
    expect(error.errors[0]).toBe(reason);
    expect(error.cause).toBe(reason);
    expect(error.errors[1]).toMatchObject({ id: 'up', phase: 'release', cause: refused });
  });
});

const fail = (value: unknown) => () => {
  throw value;
};

/** A project with one value that each test fails to release. */
const failing = (dispose: () => void) => tinfra.value('v', () => 1, { scope: 'test', dispose });

describe('the failure of a body and that of its cleanup', () => {
  it('stay two when they are the same value', async () => {
    const error = await caught(failing(fail(null)).run({ needs: ['v'] }, fail(null)));
    assert(error instanceof AggregateError);
    expect(error.errors).toEqual([null, null]);
    expect(error.cause).toBeNull();
  });

  it('keep a foreign value as it is, without asking it what it is', async () => {
    const own = new Proxy(new Error('own'), {
      getPrototypeOf: () => {
        throw new Error('inspected');
      },
    });
    const refused = new Error('refused');
    const error = await caught(failing(fail(refused)).run({ needs: ['v'] }, fail(own)));
    assert(error instanceof AggregateError);
    expect(error.errors[0] === own).toBe(true);
    expect(error.errors[1]).toBe(refused);
  });
});

/** A resource whose start fails with `rejection`, once both of the two that start have been called. */
function unstartable(rejection: unknown, met: () => Promise<void>): Resource {
  const acquire = async () => {
    await met();
    throw rejection;
  };
  return {
    kind: 'test',
    config: {},
    inputs: {},
    provider: { kind: 'test', ownership: 'owned', outputs: [], acquire },
  };
}

/** What a session lists as not released when its two resources fail to start with these. */
async function unreleasedBy(first: unknown, second: unknown) {
  let meet = noop;
  const both = new Promise<void>((done) => (meet = done));
  let waiting = 0;
  const met = () => {
    if (++waiting === 2) meet();
    return both;
  };
  const error = await caught(
    withSession({ a: unstartable(first, met), b: unstartable(second, met) }, async () => {}),
  );
  assert(error instanceof ResourceError);
  return error.cleanup.map((failure) => failure.cause);
}

describe('a start that fails and cannot undo what it did', () => {
  it('lists what two starts left, however equal the values are', async () => {
    for (const left of [null, Number.NaN, new Error('left')]) {
      const first = combineFailures([new Error('a'), left]);
      const second = combineFailures([new Error('b'), left]);
      expect(await unreleasedBy(first, second)).toEqual([left, left]);
    }
  });

  it('lists once what one start shared by two resources left', async () => {
    const shared = combineFailures([new Error('start'), null]);
    expect(await unreleasedBy(shared, shared)).toEqual([null]);
  });
});
