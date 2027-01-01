import { external } from '../../../src/infrastructure';
import { ref, TinfraError } from '../../../src';
import type { Resource } from '../../../src';
import type { Bindings, Names, Tinfra } from '../../../src/runtime/environment';
import type { Runner } from '../../../src/runtime/environment';
import { describe, expect, it, vi } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';

/** An owned resource that records its lifecycle in `log`. */
function owned(log: string[], name: string): Resource<{ url: string }> {
  return {
    kind: 'probe',
    config: {},
    inputs: {},
    provider: {
      kind: 'probe',
      ownership: 'owned',
      outputs: ['url'],
      async acquire() {
        log.push(`acquire ${name}`);
        return {
          outputs: { url: `url:${name}` },
          ready: async () => {},
          release: async () => {
            log.push(`release ${name}`);
          },
        };
      },
    },
  };
}

function project(log: string[]) {
  return tinfra
    .bind('db', owned(log, 'db'))
    .bind('cache', owned(log, 'cache'))
    .bind('api', ({ db }) => ({
      ...external({ seen: '' }),
      inputs: { DB: ref(db, 'url') },
    }))
    .value('users', ({ db }) => ({ via: db.url }), {
      scope: 'test',
      needs: ['db'],
    });
}

/** A host whose `names` a worker asked for, which is what starts them. */
async function hosted<B extends Bindings>(t: Tinfra<B>, names: readonly Names<B>[]) {
  const host = await t.runtime.host();
  const worker = await t.runtime.session(names, { connection: host.connection });
  await worker.close();
  return host;
}

describe('host and attach', () => {
  it('starts each resource once, when first asked for, and releases on close', async () => {
    const log: string[] = [];
    const t = project(log);
    const host = await t.runtime.host();
    expect(log).toEqual([]);
    for (let worker = 0; worker < 2; worker++) {
      await using session = await t.runtime.session(['api', 'cache', 'db'], {
        connection: host.connection,
      });
      expect(session.values.db.url).toBe('url:db');
    }
    await host.close();
    await host.close();
    expect(log.toSorted()).toEqual(['acquire cache', 'acquire db', 'release cache', 'release db']);
  });

  it('starts ahead of any worker only what `preload` names need', async () => {
    const log: string[] = [];
    const host = await project(log).runtime.host(undefined, { preload: ['users'] });
    expect(log).toEqual(['acquire db']);
    await host.close();
  });

  it('refuses to preload what it does not serve, before starting it', async () => {
    const log: string[] = [];
    await expect(
      project(log).runtime.host(['users'], { preload: ['cache'] }),
    ).rejects.toMatchObject({ code: 'missing_resource' });
    expect(log).toEqual([]);
  });

  it('lets another process attach to the outputs without starting or releasing anything', async () => {
    const hostLog: string[] = [];
    const host = await project(hostLog).runtime.host();
    const workerLog: string[] = [];
    const worker = project(workerLog);
    {
      await using session = await worker.runtime.session(['users', 'db'], {
        connection: host.connection,
      });
      await using test = await session.test(['users', 'db']);
      expect(test.values.users.via).toBe('url:db');
      expect(test.values.db.url).toBe('url:db');
    }
    expect(workerLog).toEqual([]);
    expect(hostLog).toEqual(['acquire db']);
    await host.close();
  });

  it('keeps an attached session, and its suite and test scopes, within what is served', async () => {
    const hostLog: string[] = [];
    await using host = await project(hostLog).runtime.host(['db']);
    const log: string[] = [];
    const worker = project(log);
    const options = { connection: host.connection };
    await expect(worker.runtime.session(['cache'], options)).rejects.toThrow(
      'The host does not serve: cache',
    );
    await using session = await worker.runtime.session(['db'], options);
    await expect(session.test(['cache'])).rejects.toThrow(/cache/);
    await using suite = await session.suite(['db']);
    await expect(suite.test(['cache'])).rejects.toThrow(/cache/);
    expect(log).toEqual([]);
    expect(hostLog).toEqual(['acquire db']);
  });

  it('acquires nothing itself when the connection leads to no host', async () => {
    const log: string[] = [];
    await expect(project(log).runtime.session(['users'], { connection: '' })).rejects.toThrow();
    expect(log).toEqual([]);
  });

  it('builds session values in the attaching process and disposes them there', async () => {
    const disposed: string[] = [];
    const t = tinfra.bind('db', owned([], 'db')).value(
      'pool',
      ({ db }) => ({
        url: db.url,
        async [Symbol.asyncDispose]() {
          disposed.push('pool');
        },
      }),
      { scope: 'session', needs: ['db'] },
    );
    const host = await t.runtime.host();
    const session = await t.runtime.session(['pool'], { connection: host.connection });
    expect(session.values.pool.url).toBe('url:db');
    await session.close();
    expect(disposed).toEqual(['pool']);
    await host.close();
  });
});

function usedBy(log: string[], name: string, answer: boolean | Error) {
  return {
    used: async (outputs: Readonly<Record<string, string>>) => {
      log.push(`check ${name} ${outputs['url']}`);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

describe('bind expect.used deadline', () => {
  it('fails a probe that never settles once the deadline passes, and still releases', async () => {
    const log: string[] = [];
    const t = tinfra.bind('sim', owned(log, 'sim'), {
      expect: { used: () => new Promise<boolean>(() => {}) },
    });
    const host = await hosted(t, ['sim']);
    vi.useFakeTimers();
    try {
      const closing = host.close().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(30_000);
      const failure = await closing;
      if (!(failure instanceof Error) || !(failure.cause instanceof Error))
        throw new Error('Expected an error with a cause');
      expect(failure.message).toBe('Could not check that binding "sim" was used');
      expect(failure.cause.message).toBe('The check did not settle within 30000 ms');
      expect(log.at(-1)).toBe('release sim');
    } finally {
      vi.useRealTimers();
    }
  });
});

const never = () => new Promise<boolean>(() => {});
const slow = () => new Promise<boolean>((done) => setTimeout(() => done(true), 40_000));

describe('bind expect.timeoutMs', () => {
  it('fails a probe slower than the declared deadline and says that deadline', async () => {
    const t = tinfra.bind('sim', owned([], 'sim'), {
      expect: { used: never, timeoutMs: 1000 },
    });
    const host = await hosted(t, ['sim']);
    vi.useFakeTimers();
    try {
      const closing = host.close().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(999);
      let settled = false;
      void closing.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const failure = await closing;
      if (!(failure instanceof Error) || !(failure.cause instanceof Error))
        throw new Error('Expected an error with a cause');
      expect(failure.cause.message).toBe('The check did not settle within 1000 ms');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a probe use the whole declared deadline, longer than the default', async () => {
    const t = tinfra.bind('sim', owned([], 'sim'), {
      expect: { used: slow, timeoutMs: 60_000 },
    });
    const host = await hosted(t, ['sim']);
    vi.useFakeTimers();
    try {
      const closing = host.close();
      await vi.advanceTimersByTimeAsync(40_000);
      await closing;
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31])(
    'refuses a deadline of %s before anything starts, naming the binding',
    async (timeoutMs) => {
      const log: string[] = [];
      const bound = tinfra.bind('sim', owned(log, 'sim'), {
        expect: { used: async () => true, timeoutMs },
      });
      const failure = await hosted(bound, ['sim']).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(TinfraError);
      expect(failure).toMatchObject({
        code: 'invalid_binding',
        message: `Binding "sim": expect.timeoutMs must be a positive integer number of milliseconds up to 2147483647, got ${timeoutMs}`,
      });
      expect(log).toEqual([]);
    },
  );
});

describe('bind expect.used in workers', () => {
  it('never runs the check in a process that attaches to the outputs of a host', async () => {
    const log: string[] = [];
    const t = tinfra.bind('sim', owned(log, 'sim'), {
      expect: usedBy(log, 'sim', true),
    });
    const host = await t.runtime.host();
    const session = await t.runtime.session(['sim'], { connection: host.connection });
    await session.close();
    expect(log).toEqual(['acquire sim']);
    await host.close();
    expect(log).toEqual(['acquire sim', 'check sim url:sim', 'release sim']);
  });
});

describe('bind expect.used', () => {
  it('checks after the tests and before the resource is released', async () => {
    const log: string[] = [];
    const host = await hosted(
      tinfra.bind('sim', owned(log, 'sim'), { expect: usedBy(log, 'sim', true) }),
      ['sim'],
    );
    log.push('tests');
    await host.close();
    expect(log).toEqual(['acquire sim', 'tests', 'check sim url:sim', 'release sim']);
  });

  it('fails the close naming the binding and the reason, and still releases', async () => {
    const log: string[] = [];
    const t = tinfra.bind('sim', owned(log, 'sim'), {
      expect: { ...usedBy(log, 'sim', false), reason: 'the Core never reached it' },
    });
    const host = await hosted(t, ['sim']);
    const failure = await host.close().catch((error: unknown) => error);
    expect(failure).toEqual(
      expect.objectContaining({
        code: 'expectation_failed',
        message:
          'Binding "sim" was expected to be used during the session, but it was not: the Core never reached it',
      }),
    );
    expect(log.at(-1)).toBe('release sim');
    expect(JSON.stringify(failure)).not.toContain('url:sim');
  });

  it('skips a binding that no worker asked for, even a preloaded one', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('sim', owned(log, 'sim'), { expect: usedBy(log, 'sim', false) })
      .bind('db', owned(log, 'db'));
    await t.runtime.host(undefined, { preload: ['sim'] }).then((host) => host.close());
    expect(log).toEqual(['acquire sim', 'release sim']);
  });

  it('counts a throwing probe as a failure and keeps its cause', async () => {
    const log: string[] = [];
    const probe = new Error('connect ECONNREFUSED');
    const host = await hosted(
      tinfra.bind('sim', owned(log, 'sim'), { expect: usedBy(log, 'sim', probe) }),
      ['sim'],
    );
    const failure = await host.close().catch((error: unknown) => error);
    expect(failure).toEqual(
      expect.objectContaining({
        code: 'expectation_failed',
        message: 'Could not check that binding "sim" was used',
        cause: probe,
      }),
    );
    expect(log.at(-1)).toBe('release sim');
  });

  it('reports every unused binding at once', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('a', owned(log, 'a'), { expect: usedBy(log, 'a', false) })
      .bind('b', owned(log, 'b'), { expect: usedBy(log, 'b', true) })
      .bind('c', owned(log, 'c'), { expect: usedBy(log, 'c', false) });
    const host = await hosted(t, ['a', 'b', 'c']);
    const failure = await host.close().catch((error: unknown) => error);
    if (!(failure instanceof AggregateError)) throw new Error('Expected an AggregateError');
    expect(failure.errors.map((error: Error) => error.message)).toEqual([
      'Binding "a" was expected to be used during the session, but it was not',
      'Binding "c" was expected to be used during the session, but it was not',
    ]);
  });

  it('does not check when the session already failed', async () => {
    const log: string[] = [];
    const host = await hosted(
      tinfra.bind('sim', owned(log, 'sim'), { expect: usedBy(log, 'sim', false) }),
      ['sim'],
    );
    await host.close({ failed: true });
    expect(log).toEqual(['acquire sim', 'release sim']);
  });
});

describe('bind expect.used in handles, sessions and runs', () => {
  it('checks when a start() handle closes and when a session closes', async () => {
    const log: string[] = [];
    const t = tinfra.bind('sim', owned(log, 'sim'), {
      expect: usedBy(log, 'sim', false),
    });
    const unused = { code: 'expectation_failed' };
    const started = await t.start({ needs: ['sim'] });
    const failure = await started.close().catch((error: unknown) => error);
    if (!(failure instanceof AggregateError)) throw new Error('Expected an AggregateError');
    expect(failure.errors).toEqual([expect.objectContaining(unused)]);
    const skipped = await t.runtime.session(['sim']);
    await expect(skipped.close({ failed: true })).resolves.toBeUndefined();
    const session = await t.runtime.session(['sim']);
    await expect(session.close()).rejects.toMatchObject(unused);
    expect(log.filter((line) => line.startsWith('check'))).toHaveLength(2);
  });

  it('wraps even a single unused binding of `run` in an AggregateError', async () => {
    const log: string[] = [];
    const t = tinfra.bind('sim', owned(log, 'sim'), {
      expect: usedBy(log, 'sim', false),
    });
    const failure = await t.run({ needs: ['sim'] }, () => {}).catch((error: unknown) => error);
    if (!(failure instanceof AggregateError)) throw new Error('Expected an AggregateError');
    expect(failure.errors).toEqual([expect.objectContaining({ code: 'expectation_failed' })]);
    expect(log.at(-1)).toBe('release sim');
  });

  it('cannot be combined with a resource that changes per scope', async () => {
    const log: string[] = [];
    const t = tinfra.bind('sim', owned(log, 'sim'), {
      fresh: 'test',
      expect: usedBy(log, 'sim', true),
    });
    await expect(t.runtime.host()).rejects.toThrow(/cannot expect to be used: it changes per test/);
  });
});

function standalone() {
  const tests: (() => unknown)[] = [];
  const hooks: (() => unknown)[] = [];
  const runner: Runner = {
    test: Object.assign((_name: string, _options: object, fn: () => unknown) => tests.push(fn), {
      skip: () => {},
      only: () => {},
    }),
    afterAll: (fn) => void hooks.push(fn),
    connection: () => undefined,
  };
  return { runner, tests, end: async () => hooks[0]?.() };
}

describe('bind expect.used outside tinfra test', () => {
  it.each([
    { answer: true, outcome: 'passes' },
    { answer: false, outcome: 'fails' },
  ])('$outcome when the file ends and the probe answers $answer', async ({ answer }) => {
    const log: string[] = [];
    const { runner, tests, end } = standalone();
    const t = tinfra.bind('sim', owned(log, 'sim'), {
      expect: usedBy(log, 'sim', answer),
    });
    t.test(runner)('t', { needs: [] }, async (_, { get }) => {
      await get('sim');
      log.push('body');
    });
    await tests[0]?.();
    const outcome = end();
    if (answer) await outcome;
    else await expect(outcome).rejects.toMatchObject({ code: 'expectation_failed' });
    expect(log).toEqual(['acquire sim', 'body', 'check sim url:sim', 'release sim']);
  });

  it('skips a binding the test never asked for', async () => {
    const log: string[] = [];
    const { runner, tests, end } = standalone();
    const t = tinfra
      .bind('sim', owned(log, 'sim'), { expect: usedBy(log, 'sim', true) })
      .bind('other', owned(log, 'other'), {
        expect: usedBy(log, 'other', false),
      });
    t.test(runner)('t', { needs: [] }, async (_, { get }) => {
      await get('sim');
    });
    await tests[0]?.();
    await end();
    expect(log).toEqual(['acquire sim', 'check sim url:sim', 'release sim']);
  });
});
