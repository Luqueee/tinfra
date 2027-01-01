import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { TinfraError } from '../../../src/runtime/errors';
import { ResourceError, withSession } from '../../../src/runtime/execution';
import { cleanupDeadline, isDuration, ref } from '../../../src/runtime/resources';
import type { Input, Resource } from '../../../src/runtime/resources';

type Release = (signal: AbortSignal) => unknown;

function resource(release: Release, inputs: Record<string, Input> = {}): Resource {
  return {
    kind: 'test',
    config: {},
    inputs,
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'url' },
        ready: async () => {},
        release: async ({ signal }) => {
          await release(signal);
        },
      }),
    },
  };
}

const never = () => new Promise<never>(() => {});
const noop = () => {};
const after = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const block = (ms: number) => {
  const until = performance.now() + ms;
  while (performance.now() < until);
};

/** Resolves once `count` releases are running at the same time. */
function together(count: number) {
  let met: () => void = noop;
  const promise = new Promise<void>((done) => (met = done));
  let waiting = 0;
  return () => {
    waiting += 1;
    if (waiting === count) met();
    return promise;
  };
}

async function rejected(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error('Expected a rejection');
}

describe('the release of a session', () => {
  it('releases dependents first and independent resources at the same time', async () => {
    const events: string[] = [];
    const meet = together(2);
    const released = (id: string) => async () => {
      events.push(id);
      if (id === 'db' || id === 'cache') await meet();
      events.push(`${id} done`);
    };
    const db = resource(released('db'));
    const cache = resource(released('cache'));
    const api = resource(released('api'), { db: ref(db, 'url'), cache: ref(cache, 'url') });
    const worker = resource(released('worker'), { api: ref(api, 'url') });
    await withSession({ db, cache, api, worker }, async () => {}, { cleanupTimeoutMs: 2000 });
    expect(events.slice(0, 4)).toEqual(['worker', 'worker done', 'api', 'api done']);
    expect(events.slice(4, 6).toSorted()).toEqual(['cache', 'db']);
  });

  it('runs at most `concurrency` releases at once', async () => {
    let running = 0;
    let most = 0;
    const release = async () => {
      most = Math.max(most, ++running);
      await new Promise((done) => setTimeout(done, 10));
      running -= 1;
    };
    const environment = Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e'].map((id) => [id, resource(release)]),
    );
    await withSession(environment, async () => {}, { concurrency: 2 });
    expect(most).toBe(2);
  });

  it('gives every release one deadline, starts all of them and names the unfinished ones', async () => {
    const signals: AbortSignal[] = [];
    const hang: Release = (signal) => {
      signals.push(signal);
      return never();
    };
    const db = resource(hang);
    const api = resource(hang, { db: ref(db, 'url') });
    const worker = resource(hang, { api: ref(api, 'url') });
    const started = performance.now();
    const error = await rejected(
      withSession({ db, api, worker }, async () => {}, { cleanupTimeoutMs: 200 }),
    );
    expect(performance.now() - started).toBeLessThan(600);
    expect(signals).toHaveLength(3);
    expect(new Set(signals).size).toBe(1);
    expect(error).toBeInstanceOf(ResourceError);
    if (!(error instanceof ResourceError)) return;
    expect([error.id, ...error.cleanup.map((failure) => failure.id)]).toEqual([
      'worker',
      'api',
      'db',
    ]);
    expect(error.phase).toBe('release');
    expect(error.cause).toBeInstanceOf(TinfraError);
    expect(error.cause).toMatchObject({
      code: 'timeout',
      message: 'Resource worker was not released within 200 ms',
    });
  });

  it('confirms a release that ends at once, even with the time over', async () => {
    const released: string[] = [];
    const db = resource(() => released.push('db'));
    const api = resource(never, { db: ref(db, 'url') });
    const error = await rejected(
      withSession({ db, api }, async () => {}, { cleanupTimeoutMs: 50 }),
    );
    expect(released).toEqual(['db']);
    expect(error).toMatchObject({ id: 'api', cleanup: [] });
  });

  it('starts the deadline when the cleanup starts, not with the session', async () => {
    const db = resource(async () => new Promise((done) => setTimeout(done, 50)));
    await expect(
      withSession({ db }, () => new Promise((done) => setTimeout(done, 1200, 'used')), {
        cleanupTimeoutMs: 1000,
      }),
    ).resolves.toBe('used');
  });
});

describe('a release that fails or is interrupted', () => {
  it('keeps a falsy failure of the body first, followed by the releases that failed', async () => {
    const failing = resource(() => Promise.reject(new Error('refused')));
    const error = await rejected(
      withSession({ a: failing, b: resource(never) }, () => Promise.reject(0), {
        cleanupTimeoutMs: 50,
      }),
    );
    expect(error).toBeInstanceOf(AggregateError);
    if (!(error instanceof AggregateError)) return;
    expect(error.errors[0]).toBe(0);
    expect(
      error.errors
        .slice(1)
        .map((failure: ResourceError) => failure.id)
        .toSorted(),
    ).toEqual(['a', 'b']);
  });

  it('releases within the deadline after the session is aborted', async () => {
    const controller = new AbortController();
    const released: boolean[] = [];
    const db = resource((signal) => released.push(signal.aborted));
    const reason = new Error('stop');
    await expect(
      withSession(
        { db },
        () => {
          controller.abort(reason);
          return never();
        },
        { signal: controller.signal },
      ),
    ).rejects.toBe(reason);
    expect(released).toEqual([false]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31])(
    'refuses a deadline of %p before acquiring anything',
    async (cleanupTimeoutMs) => {
      let acquired = false;
      const db = resource(() => {});
      const spied = {
        ...db,
        provider: {
          ...db.provider,
          acquire: () => {
            acquired = true;
            return never();
          },
        },
      };
      await expect(
        withSession({ db: spied }, async () => {}, { cleanupTimeoutMs }),
      ).rejects.toThrow(RangeError);
      expect(acquired).toBe(false);
    },
  );

  it('reports a release that never ends when nothing else keeps the process alive', () => {
    const execution = resolve(import.meta.dirname, '../../../src/runtime/execution/index.ts');
    const script = `
      import { withSession } from ${JSON.stringify(execution)};
      const db = { kind: 'test', config: {}, inputs: {}, provider: { kind: 'test', ownership: 'owned', outputs: [],
        acquire: async () => ({ outputs: {}, ready: async () => {}, release: () => new Promise(() => {}) }) } };
      await withSession({ db }, async () => {}, { cleanupTimeoutMs: 200 }).then(
        () => console.log('passed'),
        (error) => console.log(error.message, '|', error.cause.message),
      );
    `;
    const { status, stdout } = spawnSync('bun', ['-e', script], {
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(stdout.trim()).toBe(
      'Resource db failed during release | Resource db was not released within 200 ms',
    );
    expect(status).toBe(0);
  });
});

const blockThenHang = () => {
  block(80);
  return never();
};

describe('a cleanup deadline', () => {
  const late = { code: 'timeout', message: 'work was not released within 10 ms' };

  it.each([
    ['before it settles', async () => block(80)],
    ['before it returns', () => block(80)],
  ])('fails a release that blocked the event loop past it %s', async (_name, work) => {
    const deadline = cleanupDeadline(10);
    await expect(Effect.runPromise(deadline.run('work', work))).rejects.toMatchObject(late);
    expect(deadline.signal.aborted).toBe(true);
  });

  it('waits only for what is left after a release blocked before answering', async () => {
    const started = performance.now();
    const run = Effect.runPromise(cleanupDeadline(100).run('work', blockThenHang));
    await expect(run).rejects.toMatchObject({ code: 'timeout' });
    const elapsed = performance.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(99);
    expect(elapsed).toBeLessThan(160);
  });

  it('is aborted for what starts after it, even if no timer could run', async () => {
    const deadline = cleanupDeadline(10);
    const { signal } = deadline;
    block(30);
    const seen: boolean[] = [];
    await Effect.runPromise(deadline.run('work', () => seen.push(deadline.signal.aborted)));
    expect(seen).toEqual([true]);
    expect(signal.aborted).toBe(true);
  });

  it('keeps the own failure of a release that ended late', async () => {
    const own = new Error('refused');
    const work = async () => {
      block(30);
      throw own;
    };
    await expect(Effect.runPromise(cleanupDeadline(10).run('work', work))).rejects.toBe(own);
  });

  it('leaves no timer to abort it once every release ended in time', async () => {
    const deadline = cleanupDeadline(40);
    const { signal } = deadline;
    await Effect.runPromise(deadline.run('work', () => after(5)));
    await after(80);
    expect(signal.aborted).toBe(false);
  });

  it('counts from the first read of its signal, without starting again', async () => {
    const deadline = cleanupDeadline(150);
    const { signal } = deadline;
    await after(100);
    const started = performance.now();
    await expect(Effect.runPromise(deadline.run('work', never))).rejects.toMatchObject({
      code: 'timeout',
    });
    expect(performance.now() - started).toBeLessThan(120);
    expect(signal.aborted).toBe(true);
  });

  it('keeps counting while a release overlaps work that does not count', async () => {
    const deadline = cleanupDeadline(50);
    await Effect.runPromise(deadline.run('first', noop));
    const checks = deadline.outside(() => after(200));
    const started = performance.now();
    await expect(Effect.runPromise(deadline.run('work', never))).rejects.toMatchObject({
      code: 'timeout',
    });
    expect(performance.now() - started).toBeLessThan(150);
    await checks;
  });

  it('accepts whole milliseconds that a timer can wait for', () => {
    expect([1, 2 ** 31 - 1].map((ms) => isDuration(ms))).toEqual([true, true]);
    expect([0, 1.5, 2 ** 31, Number.NaN].map((ms) => isDuration(ms))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(isDuration(11, 10)).toBe(false);
  });
});
