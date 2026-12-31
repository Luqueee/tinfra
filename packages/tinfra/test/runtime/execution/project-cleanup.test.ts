import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { external } from '../../../src/infrastructure';
import { tinfra } from '../../../src/runtime/environment';
import type { Runner } from '../../../src/runtime/environment';
import type { Resource } from '../../../src/runtime/resources';

const never = () => new Promise<never>(() => { });
const after = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function owned(release: () => unknown, expectUsed?: Resource['expect']): Resource {
  return {
    kind: 'test',
    config: {},
    inputs: {},
    ...(expectUsed ? { expect: expectUsed } : {}),
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'url' },
        ready: async () => { },
        release: async () => {
          await release();
        },
      }),
    },
  };
}

const noop = () => { };

/** `passed` resolves once the test, or what it holds, calls `pass`. */
function barrier() {
  let pass = noop;
  const passed = new Promise<void>((done) => (pass = () => done()));
  return { passed, pass: () => pass() };
}

/** The timeout that `project.test` asks the runner to give the hook that cleans up. */
function hookTimeout(project: { test(runner: Runner): unknown }): number | undefined {
  let timeout: number | undefined;
  project.test({
    test: Object.assign(noop.bind(null), { skip: noop, only: noop }),
    afterAll: (_fn, timeoutMs) => (timeout = timeoutMs),
    outputs: () => undefined,
  });
  return timeout;
}

/** Every message of a failure and of what it aggregates. */
function messages(error: unknown): string[] {
  if (error instanceof AggregateError) return error.errors.flatMap(messages);
  if (!(error instanceof Error)) return [String(error)];
  const cleanup: unknown = Reflect.get(error, 'cleanup');
  const rest = Array.isArray(cleanup) ? cleanup.flatMap(messages) : [];
  return [error.message, ...(error.cause ? messages(error.cause) : []), ...rest];
}

async function failure(work: Promise<unknown>): Promise<string[]> {
  try {
    await work;
  } catch (error) {
    return messages(error);
  }
  throw new Error('Expected a rejection');
}

describe('the cleanup deadline of a project', () => {
  it('is set on a derived project, kept by what derives from it, and not on the original', () => {
    const base = tinfra.bind('db', external({ url: 'postgres://db' }));
    const configured = base.configure({ cleanupTimeoutMs: 90_000 });
    expect(hookTimeout(base)).toBe(65_000);
    expect(hookTimeout(configured)).toBe(95_000);
    const derived = configured
      .value('v', () => 1, { scope: 'test' })
      .with({ db: external({ url: 'postgres://other' }) })
      .testing({ inferNeeds: false })
      .include('other', base.configure({ cleanupTimeoutMs: 1 }))
      .configure({});
    expect(hookTimeout(derived)).toBe(95_000);
    expect(derived.testing()).toEqual({ inferNeeds: false });
  });

  it.each([0, 1.5, Number.NaN, 2 ** 31 - 5000])('cannot be %p', (cleanupTimeoutMs) => {
    expect(() => tinfra.configure({ cleanupTimeoutMs })).toThrow(RangeError);
  });

  it('is one for values, clients and resources, and names what did not finish', async () => {
    const released: string[] = [];
    const project = tinfra
      .configure({ cleanupTimeoutMs: 200 })
      .bind('db', owned(never), { client: async () => ({ [Symbol.asyncDispose]: never }) })
      .bind(
        'cache',
        owned(() => released.push('cache')),
      )
      .value('users', () => 'users', { scope: 'test', dispose: never });
    const env = await project.start({ needs: ['db', 'cache', 'users'] });
    const started = performance.now();
    const failed = await failure((async () => env[Symbol.asyncDispose]())());
    expect(performance.now() - started).toBeLessThan(600);
    expect(failed).toContain('Value "users" was not released within 200 ms');
    expect(failed).toContain('The client of "db" was not released within 200 ms');
    expect(failed).toContain('Resource db was not released within 200 ms');
    expect(released).toEqual(['cache']);
  });

  it('closes clients of different bindings at the same time', async () => {
    let met: () => void = noop;
    const both = new Promise<void>((done) => (met = done));
    let closing = 0;
    const client = async () => ({
      [Symbol.asyncDispose]: () => {
        closing += 1;
        if (closing === 2) met();
        return both;
      },
    });
    const project = tinfra
      .configure({ cleanupTimeoutMs: 500 })
      .bind(
        'a',
        owned(() => { }),
        { client },
      )
      .bind(
        'b',
        owned(() => { }),
        { client },
      );
    const session = await project.runtime.session(['a', 'b']);
    await expect(session.close()).resolves.toBeUndefined();
  });

  it('waits for a child that is already closing, and reports its failure only to its owner', async () => {
    const events: string[] = [];
    const project = tinfra
      .bind(
        'db',
        owned(() => events.push('db released')),
      )
      .value('row', () => 'row', {
        scope: 'test',
        dispose: async () => {
          await after(50);
          events.push('row disposed');
          throw new Error('row');
        },
      });
    const session = await project.runtime.session(['db', 'row']);
    const scope = await session.test(['row']);
    const child = failure(scope.close());
    await session.close();
    expect(events).toEqual(['row disposed', 'db released']);
    expect(await child).toContain('row');
  });
});

describe('what the cleanup deadline covers', () => {
  it('covers a `run` whose body left an acquisition that never ends', async () => {
    const entered = barrier();
    const acquire = () => {
      entered.pass();
      return never();
    };
    const stuck: Resource = {
      ...owned(() => { }),
      provider: { kind: 'test', ownership: 'owned', outputs: ['url'], acquire },
    };
    const project = tinfra.configure({ cleanupTimeoutMs: 100 }).bind('db', stuck);
    const failed = await failure(
      project.run({ needs: [] }, async (_, { get }) => {
        void get('db').catch(() => { });
        await entered.passed;
      }),
    );
    expect(failed).toContain('A binding still being acquired was not released within 100 ms');
  });

  it('releases what an acquisition delivers after the close gave up on it', async () => {
    const released: string[] = [];
    const [entered, arrival, gone] = [barrier(), barrier(), barrier()];
    const late = owned(() => {
      released.push('db');
      gone.pass();
    });
    const slow: Resource = {
      ...late,
      provider: {
        ...late.provider,
        acquire: async (...args) => {
          entered.pass();
          await arrival.passed;
          return late.provider.acquire(...args);
        },
      },
    };
    const project = tinfra.configure({ cleanupTimeoutMs: 50 }).bind('db', slow);
    const failed = await failure(
      project.run({ needs: [] }, async (_, { get }) => {
        void get('db').catch(() => { });
        await entered.passed;
      }),
    );
    expect(failed).toContain('A binding still being acquired was not released within 50 ms');
    expect(released).toEqual([]);
    // The close gave up: only now does the lease arrive.
    arrival.pass();
    await gone.passed;
    expect(released).toEqual(['db']);
  });

  it('does not count the `expect` checks', async () => {
    const released: string[] = [];
    const slow = owned(
      async () => {
        await after(20);
        released.push('db');
      },
      { used: () => after(300).then(() => true) },
    );
    const session = await tinfra
      .configure({ cleanupTimeoutMs: 200 })
      .bind('db', slow)
      .value('v', () => 'v', { scope: 'session', dispose: () => after(20) })
      .runtime.session(['db', 'v']);
    await expect(session.close()).resolves.toBeUndefined();
    expect(released).toEqual(['db']);
  });

  it('reaches the hook of `bun:test`, whose own default would stop it first', async () => {
    const source = resolve(import.meta.dirname, '../../../src');
    const directory = await mkdtemp(join(tmpdir(), 'tinfra-cleanup-hook-'));
    try {
      await writeFile(
        join(directory, 'hook.test.ts'),
        `
          import { tinfra } from ${JSON.stringify(join(source, 'runtime/environment/index.ts'))};
          import { bunTest } from ${JSON.stringify(join(source, 'runtime/execution/runners/bun/index.ts'))};
          const project = tinfra.configure({ cleanupTimeoutMs: 5500 })
            .value('v', () => 'v', { scope: 'session', dispose: () => new Promise(() => {}) });
          process.env.TINFRA_OUTPUTS = '{}';
          project.test(bunTest)('uses v', { needs: ['v'] }, () => {});
        `,
      );
      const { status, stderr } = spawnSync('bun', ['test', './hook.test.ts'], {
        cwd: directory,
        encoding: 'utf8',
        timeout: 20_000,
      });
      expect(stderr).toContain('Value "v" was not released within 5500 ms');
      expect(status).toBe(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
