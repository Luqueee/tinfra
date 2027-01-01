import { external } from '../../../src/infrastructure';
import { assert, describe, expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import type { Bindings, Tinfra, ScopeKind, ValueOptions } from '../../../src/runtime/environment';
import { combineFailures } from '../../../src/runtime/resources';
import type { Resource } from '../../../src/runtime/resources';

function untyped(t: Tinfra<Bindings>): {
  value(
    name: string,
    factory: () => unknown,
    options: ValueOptions<ScopeKind, readonly string[]>,
  ): unknown;
} {
  return t;
}

function counted(log: string[]) {
  let next = 0;
  const handle = (label: string, id: number): AsyncDisposable => ({
    async [Symbol.asyncDispose]() {
      log.push(`dispose ${label}${id}`);
    },
  });
  return tinfra
    .bind('db', external({ url: 'postgres://db' }))
    .value('client', ({ db }) => ({ url: db.url, ...handle('client', ++next) }), {
      scope: 'suite',
      needs: ['db'],
    })
    .value('user', ({ client }) => ({ via: client.url, ...handle('user', ++next) }), {
      scope: 'test',
      needs: ['client'],
    });
}

describe('values in their scopes', () => {
  it('builds each value in its own scope and disposes it there, innermost first', async () => {
    const log: string[] = [];
    const t = counted(log);
    const session = await t.runtime.session(['db', 'client', 'user']);
    const suite = await session.suite(['db', 'client', 'user']);
    const first = await suite.test(['user']);
    const second = await suite.test(['user']);
    expect(first.values.user.via).toBe('postgres://db');
    expect(first.values.user).not.toBe(second.values.user);
    await first.close();
    expect(log).toEqual(['dispose user2']);
    await session.close();
    expect(log).toEqual(['dispose user2', 'dispose user3', 'dispose client1']);
  });

  it('does not rebuild a suite value for each test', async () => {
    const log: string[] = [];
    const t = counted(log);
    const session = await t.runtime.session(['user']);
    const suite = await session.suite(['user']);
    const a = await suite.test(['user']);
    const b = await suite.test(['user']);
    expect(a.values.user.via).toBe(b.values.user.via);
    expect(log).toEqual([]);
    await session.close();
    expect(log.filter((line) => line.startsWith('dispose client'))).toEqual(['dispose client1']);
  });

  it('start gives a fresh test value every time', async () => {
    const t = counted([]);
    await using one = await t.start({ needs: ['user'] });
    await using two = await t.start({ needs: ['user'] });
    expect(one.values.user).not.toBe(two.values.user);
  });

  it('only gives a factory the bindings it declared', async () => {
    const t = tinfra
      .bind('db', external({ url: 'u' }))
      .value('probe', (seen) => Object.keys(seen), { scope: 'test', needs: ['db'] })
      .value('blind', (seen) => Object.keys(seen), { scope: 'test' });
    await using env = await t.start({ needs: ['probe', 'blind'] });
    expect(env.values.probe).toEqual(['db']);
    expect(env.values.blind).toEqual([]);
  });

  it('refuses a value that needs something shorter-lived', async () => {
    const t = tinfra.value('t', () => 1, { scope: 'test' });
    expect(() => untyped(t).value('s', () => 2, { scope: 'suite', needs: ['t'] })).toThrow(
      'it lives shorter',
    );
    const withDb = tinfra.bind('db', external({ url: 'u' })).value('c', () => 1, {
      scope: 'suite',
    });
    const session = await withDb.runtime.session(['db']);
    await expect(session.suite(['c'])).resolves.toBeDefined();
  });
});

describe('cleanup of values', () => {
  it('keeps a failed factory from leaking what was already built', async () => {
    const log: string[] = [];
    const t = counted(log).value(
      'boom',
      () => {
        throw new Error('boom');
      },
      { scope: 'suite', needs: ['client'] },
    );
    await expect(t.start({ needs: ['boom'] })).rejects.toThrow('boom');
    expect(log).toEqual(['dispose client1']);
  });

  it('cleans a value up with `dispose`, which wins over its own asyncDispose, and `with` drops it', async () => {
    const log: string[] = [];
    const t = tinfra.value(
      'dir',
      () => ({
        path: '/tmp/x',
        async [Symbol.asyncDispose]() {
          log.push('own');
        },
      }),
      {
        scope: 'test',
        dispose: async (dir) => {
          log.push(`dispose ${dir.path}`);
        },
      },
    );
    const test = await t.runtime.session([]).then((session) => session.test(['dir']));
    expect(test.values.dir.path).toBe('/tmp/x');
    await test.close();
    expect(log).toEqual(['dispose /tmp/x']);
    const fake = t.with({ dir: () => ({ path: '/fake' }) });
    await (await fake.runtime.session([]).then((session) => session.test(['dir']))).close();
    expect(log).toEqual(['dispose /tmp/x']);
  });
});

describe('scopes that a child extends', () => {
  it('opens what a child asks for through its own session, but not beyond attached outputs', async () => {
    const log: string[] = [];
    const resource: Resource<{ url: string }> = {
      kind: 'test',
      config: {},
      inputs: {},
      provider: {
        kind: 'test',
        ownership: 'owned',
        outputs: ['url'],
        acquire: async () => {
          log.push('acquire');
          return {
            outputs: { url: 'u' },
            ready: async () => {},
            release: async () => void log.push('release'),
          };
        },
      },
    };
    const t = tinfra
      .bind('db', resource)
      .value('x', ({ db }) => db.url, { scope: 'test', needs: ['db'] });
    {
      await using session = await t.runtime.session([]);
      expect(log).toEqual([]);
      const first = await session.test(['x']);
      await first.close();
      const second = await session.test(['x']);
      expect([first.values.x, second.values.x]).toEqual(['u', 'u']);
      expect(log).toEqual(['acquire']);
    }
    expect(log).toEqual(['acquire', 'release']);
    await using host = await t.runtime.host([]);
    await using attached = await t.runtime.session([], { connection: host.connection });
    await expect(attached.test(['x'])).rejects.toThrow(/db/);
    expect(log).toEqual(['acquire', 'release']);
  });
});

describe('scopes that are closing', () => {
  it('releases a child that is still opening before what it uses', async () => {
    const { t, log, started, finish } = blocked();
    const session = await t.runtime.session(['base']);
    const rejected = expect(session.test(['slow'])).rejects.toMatchObject({
      code: 'scope_violation',
    });
    await started;
    const closed = session.close();
    finish();
    await Promise.all([rejected, closed]);
    expect(log).toEqual(['dispose slow', 'dispose base']);
  });

  it('waits for a child that does not finish opening no longer than the cleanup may take', async () => {
    const { t, log, started, finish } = blocked();
    const session = await t.configure({ cleanupTimeoutMs: 20 }).runtime.session(['base']);
    const rejected = expect(session.test(['slow'])).rejects.toThrow();
    await started;
    await expect(session.close()).rejects.toThrow();
    expect(log).toEqual(['dispose base']);
    // What arrives late is still released.
    finish();
    await rejected;
    expect(log).toEqual(['dispose base', 'dispose slow']);
  });

  it('cancels a resource that a child is still starting when the session closes', async () => {
    const left = new Error('still there');
    const starting = barrier();
    const t = tinfra.bind('db', unremovable(left, starting.open), { fresh: 'test' });
    const session = await t.runtime.session([]);
    const failed = session.test(['db']).then(
      () => undefined,
      (failure: unknown) => failure,
    );
    await starting.passed;
    await session.close();
    const error = await failed;
    assert(error instanceof AggregateError);
    expect(error.errors).toEqual([
      expect.objectContaining({ code: 'scope_violation' }),
      expect.objectContaining({ phase: 'release', cause: left }),
    ]);
  });

  it('opens nothing inside a scope that is closing or closed', async () => {
    let built = 0;
    const t = tinfra.value('x', () => ++built, { scope: 'test' });
    const session = await t.runtime.session([]);
    const suite = await session.suite([]);
    await suite.close();
    await expect(suite.test(['x'])).rejects.toMatchObject({ code: 'scope_violation' });
    const closed = session.close();
    await expect(session.test(['x'])).rejects.toMatchObject({ code: 'scope_violation' });
    await closed;
    expect(built).toBe(0);
  });
});

const noop = () => {};

/** A promise, `passed`, and the function that resolves it. */
function barrier() {
  let open: () => void = noop;
  const passed = new Promise<void>((resolve) => (open = resolve));
  return { passed, open };
}

/** A session value and a test value that needs it and is built only once `finish` is called. */
function blocked() {
  const log: string[] = [];
  const disposable = (label: string): AsyncDisposable => ({
    async [Symbol.asyncDispose]() {
      log.push(`dispose ${label}`);
    },
  });
  const started = barrier();
  const finished = barrier();
  const t = tinfra
    .value('base', () => disposable('base'), { scope: 'session' })
    .value(
      'slow',
      async () => {
        started.open();
        await finished.passed;
        return disposable('slow');
      },
      { scope: 'test', needs: ['base'] },
    );
  return { t, log, started: started.passed, finish: finished.open };
}

/** A resource whose start waits to be cancelled and then cannot undo what it did. */
function unremovable(left: Error, starting: () => void): Resource {
  return {
    kind: 'test',
    config: {},
    inputs: {},
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: [],
      acquire: (_config, _inputs, { signal }) =>
        new Promise<never>((_, reject) => {
          signal.addEventListener('abort', () => reject(combineFailures([signal.reason, left])), {
            once: true,
          });
          starting();
        }),
    },
  };
}

type Execute = (resource: Resource, signal: AbortSignal) => Promise<unknown>;

const executions: [string, Execute][] = [
  ['start', (resource, signal) => tinfra.bind('db', resource).start({ needs: ['db'], signal })],
  [
    'run',
    (resource, signal) => tinfra.bind('db', resource).run({ needs: ['db'], signal }, () => {}),
  ],
];

it.each(executions)(
  'gives the cancellation reason once, then what its start left, in %s',
  async (_name, execute) => {
    const controller = new AbortController();
    const reason = new Error('cancelled');
    const left = new Error('still there');
    const resource = unremovable(left, () => controller.abort(reason));
    const error = await execute(resource, controller.signal).then(
      () => undefined,
      (failure: unknown) => failure,
    );
    assert(error instanceof AggregateError);
    expect(error.errors).toEqual([
      reason,
      expect.objectContaining({ phase: 'release', cause: left }),
    ]);
  },
);
