import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Isolation } from '../../../../src/runtime';
import type { Resource } from '../../../../src';
import type { BindingOptions } from '../../../../src/runtime/environment/types';
import { tinfra } from '../../../../src/runtime/environment';
import type { Runner } from '../../../../src/runtime/environment';

/** An isolated resource whose copies can be kept; `kept` lists the copies not yet released. */
function database(log: string[], keeps = true): Resource<{ url: string }> {
  const alive = new Set<string>();
  let copies = 0;
  const isolation: Isolation = {
    ...(keeps ? { keeps: true as const } : {}),
    async prepare(outputs) {
      return {
        outputs,
        release: async () => {},
        kept: async () => [...alive],
      };
    },
    async fork(outputs) {
      const name = `${outputs['url']}/copy${++copies}`;
      alive.add(name);
      return {
        outputs: { url: name },
        release: async () => {
          alive.delete(name);
          log.push(`release ${name}`);
        },
        keep: () => name,
      };
    },
  };
  return {
    kind: 'database',
    config: {},
    inputs: {},
    isolation,
    provider: {
      kind: 'database',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'db' },
        ready: async () => {},
        release: async () => {},
      }),
    },
  };
}

let reported: string[] = [];
beforeEach(() => {
  reported = [];
  vi.spyOn(console, 'error').mockImplementation((message: string) => void reported.push(message));
});
afterEach(() => vi.restoreAllMocks());

describe('keep: on-failure', () => {
  it('keeps the copy of a test that closes as failed and says which test it was', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log), { isolate: 'test', keep: 'on-failure' });
    await using session = await t.runtime.session(['db']);
    const test = await session.test(['db']);
    await test.close({ failed: true, name: 'creates a user' });
    expect(log).toEqual([]);
    expect(reported).toEqual(['Kept "db" of test "creates a user": db/copy1']);
  });

  it('removes the copy of a test that passed', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log), { isolate: 'test', keep: 'on-failure' });
    await using session = await t.runtime.session(['db']);
    await (await session.test(['db'])).close();
    expect(log).toEqual(['release db/copy1']);
    expect(reported).toEqual([]);
  });

  it('removes the copy of a failed test when the binding did not ask to keep it', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log), { isolate: 'test' });
    await using session = await t.runtime.session(['db']);
    await (await session.test(['db'])).close({ failed: true });
    expect(log).toEqual(['release db/copy1']);
  });

  it('keeps the shared copy of a file when one of its tests failed', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log), { isolate: 'suite', keep: 'on-failure' });
    await using session = await t.runtime.session(['db']);
    const suite = await session.suite(['db']);
    await (await suite.test(['db'])).close();
    await (await suite.test(['db'])).close({ failed: true, name: 'second' });
    await suite.close();
    expect(log).toEqual([]);
    expect(reported).toEqual(['Kept "db" of test "second": db/copy1']);
  });

  it('lets the host list what remains', async () => {
    const t = tinfra.bind('db', database([]), { isolate: 'test', keep: 'on-failure' });
    await using host = await t.runtime.host();
    await using session = await t.runtime.session(['db'], { connection: host.connection });
    await (await session.test(['db'])).close({ failed: true });
    expect(await host.kept()).toEqual(['db/copy1']);
  });

  it('closes the test scope as failed when the body of a test throws', async () => {
    const t = tinfra.bind('db', database([]), { isolate: 'test', keep: 'on-failure' });
    await using host = await t.runtime.host();
    const tests: (() => unknown)[] = [];
    const runner: Runner = {
      test: Object.assign((_n: string, _o: object, fn: () => unknown) => tests.push(fn), {
        skip: () => {},
        only: () => {},
      }),
      afterAll: () => {},
      connection: () => host.connection,
    };
    t.test(runner)('creates a user', { needs: ['db'] }, () => {
      throw new Error('boom');
    });
    await expect(async () => tests[0]?.()).rejects.toThrow('boom');
    expect(reported).toEqual(['Kept "db" of test "creates a user": db/copy1']);
  });

  it('is refused without isolate, and for a resource whose copies cannot be kept', async () => {
    const options: BindingOptions = { keep: 'on-failure' };
    expect(() => tinfra.bind('db', database([]), options)).toThrow('needs `isolate`');
    const t = tinfra.bind('db', database([], false), { isolate: 'test', keep: 'on-failure' });
    await expect(t.runtime.session(['db'])).rejects.toMatchObject({
      code: 'isolation_unsupported',
    });
  });
});
