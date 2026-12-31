import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';
import { ref } from '../../../../src/runtime/resources';
import type { Resource } from '../../../../src/runtime/resources';

interface Steps {
  readonly kind?: 'job';
  readonly needs?: Resource;
  readonly startupTimeoutMs?: number;
  readonly acquire?: (signal: AbortSignal) => unknown;
  readonly ready?: () => unknown;
  /** One per lease: rejects when it dies. */
  readonly failed?: () => Promise<never>;
}

function resource(name: string, events: string[], steps: Steps = {}): Resource {
  const kind = steps.kind ?? 'test';
  return {
    kind,
    config: {},
    inputs: steps.needs ? { in: ref(steps.needs, 'url') } : {},
    ...(steps.startupTimeoutMs === undefined ? {} : { startupTimeoutMs: steps.startupTimeoutMs }),
    provider: {
      kind,
      ownership: 'owned',
      outputs: ['url'],
      acquire: async (_config, _inputs, { signal }) => {
        events.push(`acquire:${name}`);
        await steps.acquire?.(signal);
        return {
          outputs: { url: name },
          ...(steps.failed ? { failed: steps.failed() } : {}),
          ready: async () => {
            await steps.ready?.();
          },
          release: async () => void events.push(`release:${name}`),
        };
      },
    },
  };
}

/** A step that fails the first time only. */
function once(error: Error) {
  let failed = false;
  return () => {
    if (failed) return;
    failed = true;
    throw error;
  };
}

const unset = (): void => {};

/** A step that ends only when its signal aborts it. */
function aborted(signal: AbortSignal) {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
}

it('never runs a job again, even when releasing what it started worked', async () => {
  const events: string[] = [];
  const boom = new Error('failed after writing');
  const job = resource('job', events, { kind: 'job', ready: once(boom) });
  await using lab = await tinfra.bind('job', job).start({ needs: [] });
  await expect(lab.get('job')).rejects.toMatchObject({ id: 'job', cause: boom });
  await expect(lab.get('job')).rejects.toMatchObject({ id: 'job', cause: boom });
  expect(events).toEqual(['acquire:job', 'release:job']);
});

it('starts nothing that needs what failed, and both again when asked after the rollback', async () => {
  const events: string[] = [];
  const db = resource('db', events, { ready: once(new Error('not ready')) });
  const api = resource('api', events, { needs: db });
  await using lab = await tinfra.bind('db', db).bind('api', api).start({ needs: [] });
  await expect(lab.get('api')).rejects.toMatchObject({ id: 'db' });
  expect(events).toEqual(['acquire:db', 'release:db']);
  await expect(lab.get('api')).resolves.toMatchObject({ url: 'api' });
  expect(events.slice(2)).toEqual(['acquire:db', 'acquire:api']);
});

it('fails only the request whose resource times out', async () => {
  const events: string[] = [];
  await using lab = await tinfra
    .bind('slow', resource('slow', events, { startupTimeoutMs: 20, acquire: aborted }))
    .bind('other', resource('other', events))
    .start({ needs: [] });
  await lab.get('other');
  await expect(lab.get('slow')).rejects.toMatchObject({ id: 'slow', phase: 'acquire' });
  await expect(lab.get('other')).resolves.toMatchObject({ url: 'other' });
  expect(events).not.toContain('release:other');
});

it('keeps the session when a resource dies before it is ready', async () => {
  const events: string[] = [];
  const exit = new Error('exited');
  let die: (reason: Error) => void = unset;
  const failed = new Promise<never>((_, reject) => (die = reject));
  const dying = resource('dying', events, {
    failed: () => failed,
    ready: () => {
      die(exit);
      return new Promise(() => {});
    },
  });
  await using lab = await tinfra
    .bind('dying', dying)
    .bind('other', resource('other', events))
    .start({ needs: [] });
  await expect(lab.get('dying')).rejects.toMatchObject({
    id: 'dying',
    phase: 'ready',
    cause: exit,
  });
  await expect(lab.get('other')).resolves.toMatchObject({ url: 'other' });
  expect(events).toContain('release:dying');
});

it('ignores the death of a lease that a later start has replaced', async () => {
  const events: string[] = [];
  const deaths: ((reason: Error) => void)[] = [];
  const db = resource('db', events, {
    failed: () => new Promise<never>((_, reject) => deaths.push(reject)),
    ready: once(new Error('not ready')),
  });
  const lab = await tinfra.bind('db', db).start({ needs: [] });
  try {
    await expect(lab.get('db')).rejects.toMatchObject({ id: 'db' });
    await expect(lab.get('db')).resolves.toMatchObject({ url: 'db' });
    deaths[0]?.(new Error('the first one exits'));
    await new Promise<void>((done) => setImmediate(done));
    await expect(lab.get('db')).resolves.toMatchObject({ url: 'db' });
    expect(deaths).toHaveLength(2);
  } finally {
    await lab.close();
  }
  expect(events).toEqual(['acquire:db', 'release:db', 'acquire:db', 'release:db']);
});

it('takes a `ready` that throws instead of rejecting as one that did not get ready', async () => {
  const events: string[] = [];
  const boom = new Error('no port');
  const fail = once(boom);
  const db = resource('db', events);
  const throwing: Resource = {
    ...db,
    provider: {
      ...db.provider,
      acquire: async (...args) => ({
        ...(await db.provider.acquire(...args)),
        ready: () => {
          fail();
          return Promise.resolve();
        },
      }),
    },
  };
  await using lab = await tinfra.bind('db', throwing).start({ needs: [] });
  await expect(lab.get('db')).rejects.toMatchObject({ id: 'db', phase: 'ready', cause: boom });
  await expect(lab.get('db')).resolves.toMatchObject({ url: 'db' });
  expect(events).toEqual(['acquire:db', 'release:db', 'acquire:db']);
});
