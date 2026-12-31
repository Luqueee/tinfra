import { describe, expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';
import { withSession } from '../../../../src/runtime/execution';
import type { Isolation, Resource } from '../../../../src/runtime/resources';

const never = () => new Promise<void>(() => {});
/** Occupies the event loop past the bound, so no timer can run before the work is done. */
const block = async () => {
  const until = performance.now() + 120;
  while (performance.now() < until);
};
/** Work that settles only once it has been given up, so it always arrives late. */
const givenUp = (signal: AbortSignal) =>
  new Promise<void>((resolve) =>
    signal.addEventListener('abort', () => queueMicrotask(resolve), { once: true }),
  );

function resource(
  name: string,
  events: string[],
  {
    acquire,
    ...rest
  }: Partial<Resource> & { acquire?: (signal: AbortSignal) => Promise<void> } = {},
): Resource<{ url: string }> {
  return {
    kind: 'test',
    config: {},
    inputs: {},
    ...rest,
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async (_config, _inputs, { signal }) => {
        events.push(`acquire:${name}`);
        await acquire?.(signal);
        return {
          outputs: { url: name },
          ready: async () => {},
          release: async () => void events.push(`release:${name}`),
        };
      },
    },
  };
}

function isolation(events: string[], slow: 'prepare' | 'fork', stall = givenUp): Isolation {
  return {
    async prepare(outputs, { signal }) {
      if (slow === 'prepare') await stall(signal);
      return { outputs, release: async () => void events.push('release:template') };
    },
    async fork(outputs, { signal }) {
      if (slow === 'fork') await stall(signal);
      return { outputs, release: async () => void events.push('release:copy') };
    },
  };
}

describe('a startup bound that cannot be used', () => {
  it.each([
    ['zero', { startupTimeoutMs: 0 }],
    ['a fraction', { startupTimeoutMs: 1.5 }],
    ['more than a timer waits', { startupTimeoutMs: 2 ** 31 }],
    ['a string', { startupTimeoutMs: '10' }],
    ['the former name', { timeoutMs: 10 }],
  ])('refuses %s on a required dependency before acquiring', async (_why, bound) => {
    const events: string[] = [];
    const db = Object.assign(resource('db', events), bound);
    const api = resource('api', events, { dependsOn: [db] });
    await expect(withSession({ api, db }, async () => {})).rejects.toMatchObject({
      code: 'invalid_options',
    });
    const project = tinfra.bind('db', db).bind('api', resource('api', events));
    await expect(project.start({ needs: ['db'] })).rejects.toMatchObject({
      code: 'invalid_options',
    });
    expect(events).toEqual([]);
  });

  it('refuses the former binding option', () => {
    const bind = tinfra.bind.bind(tinfra);
    expect(() => {
      Reflect.apply(bind, undefined, ['db', resource('db', []), { timeoutMs: 10 }]);
    }).toThrow('startupTimeoutMs');
  });
});

describe('a start that outlives its bound', () => {
  it('stops waiting for an acquisition that never settles and reports what is left', async () => {
    const db = resource('db', [], { startupTimeoutMs: 100, acquire: never });
    const start = withSession({ db }, async () => {}, { cleanupTimeoutMs: 50 });
    await expect(start).rejects.toMatchObject({
      phase: 'acquire',
      cause: { code: 'timeout' },
      cleanup: [{ phase: 'release', cause: { code: 'timeout' } }],
    });
  });

  it('releases a lease that arrives late, once, before what it depends on', async () => {
    const events: string[] = [];
    const base = resource('base', events);
    const db = resource('db', events, {
      dependsOn: [base],
      startupTimeoutMs: 100,
      acquire: givenUp,
    });
    await expect(withSession({ base, db }, async () => {})).rejects.toMatchObject({
      phase: 'acquire',
      cause: { code: 'timeout' },
      cleanup: [],
    });
    expect(events).toEqual(['acquire:base', 'acquire:db', 'release:db', 'release:base']);
  });

  it('removes a preparation that arrives late before its resource', async () => {
    const events: string[] = [];
    const db = resource('db', events, { isolation: isolation(events, 'prepare') });
    const project = tinfra.bind('db', db, { isolate: 'test', startupTimeoutMs: 100 });
    await expect(project.start({ needs: ['db'] })).rejects.toMatchObject({
      phase: 'ready',
      cause: { code: 'timeout' },
    });
    expect(events).toEqual(['acquire:db', 'release:template', 'release:db']);
  });

  it('gives up on a private copy and removes it once when it arrives', async () => {
    const events: string[] = [];
    const db = resource('db', events, { isolation: isolation(events, 'fork') });
    const project = tinfra.bind('db', db, { isolate: 'test', startupTimeoutMs: 100 });
    {
      await using session = await project.runtime.session(['db']);
      await expect(session.test(['db'])).rejects.toMatchObject({ code: 'timeout' });
    }
    expect(events).toEqual(['acquire:db', 'release:copy', 'release:template', 'release:db']);
  });
});

describe('a start that blocks the event loop past its bound', () => {
  it('fails the acquisition and releases the lease once', async () => {
    const events: string[] = [];
    const db = resource('db', events, { startupTimeoutMs: 100, acquire: block });
    await expect(withSession({ db }, async () => {})).rejects.toMatchObject({
      phase: 'acquire',
      cause: { code: 'timeout' },
      cleanup: [],
    });
    expect(events).toEqual(['acquire:db', 'release:db']);
  });

  it('fails the preparation and removes it once', async () => {
    const events: string[] = [];
    const db = resource('db', events, { isolation: isolation(events, 'prepare', block) });
    const project = tinfra.bind('db', db, { isolate: 'test', startupTimeoutMs: 100 });
    await expect(project.start({ needs: ['db'] })).rejects.toMatchObject({
      phase: 'ready',
      cause: { code: 'timeout' },
    });
    expect(events).toEqual(['acquire:db', 'release:template', 'release:db']);
  });

  it('fails the private copy and removes it once', async () => {
    const events: string[] = [];
    const db = resource('db', events, { isolation: isolation(events, 'fork', block) });
    const project = tinfra.bind('db', db, { isolate: 'test', startupTimeoutMs: 100 });
    {
      await using session = await project.runtime.session(['db']);
      await expect(session.test(['db'])).rejects.toMatchObject({ code: 'timeout' });
    }
    expect(events).toEqual(['acquire:db', 'release:copy', 'release:template', 'release:db']);
  });
});
