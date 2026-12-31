import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';
import { ResourceError } from '../../../../src/runtime/execution';
import { ref } from '../../../../src/runtime/resources';
import type { Resource } from '../../../../src/runtime/resources';
import { carried } from './evidence';

interface Steps {
  readonly needs?: readonly Resource[];
  readonly acquire?: (signal: AbortSignal) => unknown;
  readonly ready?: () => unknown;
  readonly release?: () => unknown;
  /** Rejects when the lease dies, as a process that exits would. */
  readonly failed?: Promise<never>;
}

/** What the providers of one test saw. */
class Journal {
  readonly events: string[] = [];
  readonly sessions = new Set<string>();
  count(event: string): number {
    return this.events.filter((seen) => seen === event).length;
  }
  released(): string[] {
    return this.events.filter((seen) => seen.startsWith('release:'));
  }
}

function resource(name: string, log: Journal, steps: Steps = {}): Resource {
  return {
    kind: 'test',
    config: {},
    inputs: Object.fromEntries((steps.needs ?? []).map((need, i) => [`in${i}`, ref(need, 'url')])),
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async (_config, _inputs, { session, signal }) => {
        log.sessions.add(session);
        log.events.push(`acquire:${name}`);
        await steps.acquire?.(signal);
        return {
          outputs: { url: name },
          ...(steps.failed === undefined ? {} : { failed: steps.failed }),
          ready: async () => {
            await steps.ready?.();
            log.events.push(`ready:${name}`);
          },
          release: async () => {
            log.events.push(`release:${name}`);
            await steps.release?.();
          },
        };
      },
    },
  };
}

const unset = (): void => {};
/** Stands for the request of a callback that has not run yet. */
const idle = (): Promise<unknown> => Promise.resolve();

/** A step that the test holds: `entered` resolves once Tinfra is in it, `open` lets it through. */
function gate() {
  let enter = unset;
  let open = unset;
  let fail: (reason: Error) => void = unset;
  const entered = new Promise<void>((resolve) => {
    enter = () => resolve();
  });
  const passed = new Promise<void>((resolve, reject) => {
    open = () => resolve();
    fail = reject;
  });
  passed.catch(() => {});
  const step = () => {
    enter();
    return passed;
  };
  return { entered, open: () => open(), fail: (reason: Error) => fail(reason), step };
}

/** Fails instead of hanging when what should happen never does. */
function soon<T>(what: string, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Never happened: ${what}`)), 2000);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** One turn of the event loop, for what Tinfra should not have done by then. */
const turn = () => new Promise<void>((done) => setImmediate(done));

/** A line that every acquisition waits in; the test lets them out one at a time. */
function turnstile() {
  const waiting: (() => void)[] = [];
  let entered = 0;
  let opened = false;
  const step = () => {
    entered += 1;
    if (opened) return Promise.resolve();
    return new Promise<void>((pass) => void waiting.push(pass));
  };
  const open = () => {
    opened = true;
    for (const pass of waiting.splice(0)) pass();
  };
  return { step, open, pass: () => waiting.shift()?.(), entered: () => entered };
}

/** Looks again after every turn; the clock only stops a test that would hang. */
async function until(what: string, done: () => boolean) {
  const end = performance.now() + 2000;
  while (!done()) {
    if (performance.now() > end) throw new Error(`Never happened: ${what}`);
    await turn();
  }
}

/** A few turns, so that whatever was going to start has started. */
async function settle() {
  for (let i = 0; i < 5; i += 1) await turn();
}

/** Keeps a request that the test awaits later from being an unhandled rejection meanwhile. */
function held<T>(work: Promise<T>): Promise<T> {
  work.catch(() => {});
  return work;
}

function rejection(work: Promise<unknown>): Promise<unknown> {
  return held(
    work.then(
      () => {
        throw new Error('Expected a rejection');
      },
      (error: unknown) => error,
    ),
  );
}

it('starts what another call asks for while the first is still starting', async () => {
  const log = new Journal();
  const slow = gate();
  const fast = gate();
  const project = tinfra
    .bind('slow', resource('slow', log, { ready: slow.step }))
    .bind('fast', resource('fast', log, { ready: fast.step }));
  await project.run({ needs: [] }, async (_, { get }) => {
    try {
      const first = held(get('slow'));
      await soon('slow starts', slow.entered);
      const second = held(get('fast'));
      await soon('fast starts before slow is ready', fast.entered);
      fast.open();
      await soon('fast is handed out before slow is ready', second);
      expect(log.events).not.toContain('ready:slow');
      slow.open();
      await soon('slow is handed out', first);
    } finally {
      slow.open();
      fast.open();
    }
  });
});

it('prepares a shared dependency once, in one session, and hands out only what is ready', async () => {
  const log = new Journal();
  const starting = gate();
  const db = resource('db', log, { ready: starting.step });
  const project = tinfra
    .bind('db', db)
    .bind('api', resource('api', log, { needs: [db] }))
    .bind('worker', resource('worker', log, { needs: [db] }))
    .bind('late', resource('late', log, { needs: [db] }));
  {
    await using lab = await project.start({ needs: [] });
    try {
      let published = 0;
      const publish = <T>(values: T) => {
        published += 1;
        return values;
      };
      const api = held(lab.get(['api', 'db']).then(publish));
      const worker = held(lab.get(['worker', 'db', 'worker']).then(publish));
      await soon('db starts', starting.entered);
      await turn();
      expect(published).toBe(0);
      expect(log.events).toEqual(['acquire:db']);
      starting.open();
      const [[one, db1], [two, db2, again]] = await soon('both', Promise.all([api, worker]));
      expect([one, db1, two]).toMatchObject([{ url: 'api' }, { url: 'db' }, { url: 'worker' }]);
      expect(db2).toBe(db1);
      expect(again).toBe(two);
      await soon('a later request', lab.get('late'));
      expect(log.count('acquire:db')).toBe(1);
      expect(log.sessions.size).toBe(1);
    } finally {
      starting.open();
    }
  }
  expect(log.released()).toHaveLength(4);
  expect(log.released().at(-1)).toBe('release:db');
});

it('gives every waiter the one failure, and starts again only when asked after the rollback', async () => {
  const log = new Journal();
  const starting = gate();
  const rollback = gate();
  const boom = new Error('not ready');
  let attempts = 0;
  const flaky = resource('flaky', log, {
    acquire: () => void (attempts += 1),
    ready: () => (attempts === 1 ? starting.step() : undefined),
    release: () => (attempts === 1 ? rollback.step() : undefined),
  });
  const lab = await tinfra.bind('flaky', flaky).start({ needs: [] });
  try {
    const first = rejection(lab.get('flaky'));
    const second = rejection(lab.get('flaky'));
    await soon('it starts', starting.entered);
    starting.fail(boom);
    await soon('the failed start is rolled back', rollback.entered);
    // Made during the rollback, it joins the failure: it is not a retry.
    const during = rejection(lab.get('flaky'));
    await turn();
    expect(attempts).toBe(1);
    rollback.open();
    const heard = await soon('every caller hears', Promise.all([first, second, during]));
    for (const error of heard) expect(carried(error)).toContain(boom);
    expect(attempts).toBe(1);
    await expect(soon('a new request', lab.get('flaky'))).resolves.toMatchObject({ url: 'flaky' });
    expect(attempts).toBe(2);
    expect(log.count('release:flaky')).toBe(1);
  } finally {
    starting.open();
    rollback.open();
    await soon('the lab closes', lab.close());
  }
  expect(log.count('release:flaky')).toBe(2);
});

it('rolls back only what the failed request alone was using', async () => {
  const log = new Journal();
  const okStarting = gate();
  const badStarting = gate();
  const ownReleased = gate();
  ownReleased.open();
  const boom = new Error('not ready');
  const shared = resource('shared', log);
  const own = resource('own', log, { release: ownReleased.step });
  const lab = await tinfra
    .bind('shared', shared)
    .bind('own', own)
    .bind('ok', resource('ok', log, { needs: [shared], ready: okStarting.step }))
    .bind('bad', resource('bad', log, { needs: [shared, own], ready: badStarting.step }))
    .start({ needs: [] });
  try {
    const ok = held(lab.get('ok'));
    await soon('ok starts', okStarting.entered);
    const bad = rejection(lab.get('bad'));
    await soon('bad starts', badStarting.entered);
    badStarting.fail(boom);
    expect(carried(await soon('bad fails', bad))).toContain(boom);
    await soon('what only bad used is released', ownReleased.entered);
    expect(log.released()).toEqual(['release:bad', 'release:own']);
    okStarting.open();
    await expect(soon('ok comes up', ok)).resolves.toMatchObject({ url: 'ok' });
    await soon('the session still answers', lab.get('shared'));
  } finally {
    okStarting.open();
    badStarting.open();
    await soon('the lab closes', lab.close());
  }
  expect(log.released()).toEqual(['release:bad', 'release:own', 'release:ok', 'release:shared']);
});

it('never starts again what could not be rolled back', async () => {
  const log = new Journal();
  const boom = new Error('the job failed');
  const stuck = new Error('cannot tell whether it stopped');
  const job = resource('job', log, {
    ready: () => {
      throw boom;
    },
    release: () => {
      throw stuck;
    },
  });
  const lab = await tinfra.bind('job', job).start({ needs: [] });
  const reported: unknown[] = [];
  try {
    const first = await soon('the job fails', rejection(lab.get('job')));
    expect(carried(first)).toContain(boom);
    reported.push(first, await soon('it is refused', rejection(lab.get('job'))));
  } finally {
    await soon(
      'the lab closes',
      lab.close().catch((error: unknown) => void reported.push(error)),
    );
  }
  expect(log.count('acquire:job')).toBe(1);
  expect(reported.flatMap(carried)).toContain(stuck);
});

it('starts four at once at most across separate requests, and the next as one ends', async () => {
  const log = new Journal();
  const line = turnstile();
  const waits = (name: string) => resource(name, log, { acquire: line.step });
  const project = tinfra
    .bind('a', waits('a'))
    .bind('b', waits('b'))
    .bind('c', waits('c'))
    .bind('d', waits('d'))
    .bind('e', waits('e'))
    .bind('f', waits('f'));
  await project.run({ needs: [] }, async (_, { get }) => {
    try {
      const names = ['a', 'b', 'c', 'd', 'e', 'f'] as const;
      const all = names.map((name) => held(get(name)));
      await until('four start', () => line.entered() >= 4);
      await settle();
      expect(line.entered()).toBe(4);
      line.pass();
      await until('the fifth takes the free place', () => line.entered() >= 5);
      await settle();
      expect(line.entered()).toBe(5);
      line.open();
      await soon('every request is answered', Promise.all(all));
    } finally {
      line.open();
    }
  });
});

it('cuts a waiting run when a resource opened on demand dies, dependents released first', async () => {
  const log = new Journal();
  let die: (reason: Error) => void = unset;
  const death = new Promise<never>((_, reject) => (die = reject));
  const releasing = gate();
  const callback = gate();
  const db = resource('db', log);
  const api = resource('api', log, { needs: [db], failed: death });
  const worker = resource('worker', log, { needs: [api], release: releasing.step });
  const project = tinfra.bind('db', db).bind('api', api).bind('worker', worker);
  let request = idle;
  const running = rejection(
    project.run({ needs: ['db'] }, async (_, { get }) => {
      request = () => get('api');
      await get('api');
      await get('worker');
      await callback.step();
    }),
  );
  const reason = new Error('api died');
  try {
    await soon('the callback is waiting', callback.entered);
    die(reason);
    await soon('the teardown starts', releasing.entered);
    const again = rejection(request());
    releasing.open();
    const error = await soon('the run is cut', running);
    expect(error).toBeInstanceOf(ResourceError);
    expect(error).toMatchObject({ id: 'api', phase: 'ready', cause: reason });
    await soon('the dead address is refused', again);
  } finally {
    releasing.open();
    callback.open();
  }
  expect(log.released()).toEqual(['release:worker', 'release:api', 'release:db']);
  expect(log.count('acquire:api')).toBe(1);
});

it('closes once, after what is still starting has arrived and before what it needs', async () => {
  const log = new Journal();
  const starting = gate();
  const cancelled = gate();
  const db = resource('db', log);
  const api = resource('api', log, {
    needs: [db],
    // Ignores its signal, so its lease arrives after `close` was called.
    acquire: (signal) => {
      signal.addEventListener('abort', () => void cancelled.step(), { once: true });
      return starting.step();
    },
  });
  const lab = await tinfra.bind('db', db).bind('api', api).start({ needs: [] });
  try {
    await soon('db comes up', lab.get('db'));
    const pending = rejection(lab.get('api'));
    await soon('api starts', starting.entered);
    let closed = false;
    const closing = held(Promise.all([lab.close(), lab.close()]).then(() => (closed = true)));
    await soon('the acquisition is cancelled', cancelled.entered);
    await turn();
    expect(closed).toBe(false);
    expect(log.released()).toEqual([]);
    starting.open();
    await soon('the lab closes', closing);
    await soon('the pending request is refused', pending);
  } finally {
    starting.open();
    await soon('the lab closes', lab.close());
  }
  expect(log.released()).toEqual(['release:api', 'release:db']);
});
