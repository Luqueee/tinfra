import { describe, expect, it } from 'vitest';
import { ResourceError, withSession } from '../../../src/runtime/execution';
import { TinfraError } from '../../../src/runtime/errors';
import { ref, template } from '../../../src/runtime/resources';
import type { Input, Lease, Resource } from '../../../src/runtime/resources';

function uninitialized(): never {
  throw new Error('Deferred promise not initialized');
}

function deferred<T>() {
  let resolve: (value: T) => void = uninitialized;
  let reject: (reason?: unknown) => void = uninitialized;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function resource(
  id: string,
  events: string[],
  options: {
    inputs?: Record<string, Input>;
    ready?: () => Promise<void>;
    acquire?: () => Promise<void>;
    release?: (signal: AbortSignal) => Promise<void>;
    failed?: Promise<never>;
    borrowed?: boolean;
  } = {},
): Resource {
  return {
    kind: 'test',
    config: {},
    inputs: options.inputs ?? {},
    provider: {
      kind: 'test',
      ownership: options.borrowed ? 'borrowed' : 'owned',
      outputs: ['url'],
      async acquire(_config, inputs) {
        events.push(`acquire:${id}:${inputs.url ?? ''}`);
        await options.acquire?.();
        const lease: Lease<Record<string, string>> = {
          outputs: { url: id },
          async ready() {
            events.push(`ready:${id}`);
            await options.ready?.();
          },
          async release({ signal }) {
            events.push(`release:${id}`);
            await options.release?.(signal);
          },
          ...(options.failed ? { failed: options.failed } : {}),
        };
        return lease;
      },
    },
  };
}

describe('sessions', () => {
  it('resolves inputs after readiness and releases dependents first', async () => {
    const events: string[] = [];
    const base = resource('base', events);
    const child = resource('child', events, { inputs: { url: ref(base, 'url') } });
    await withSession({ child, base }, async () => {});
    expect(events).toEqual([
      'acquire:base:',
      'ready:base',
      'acquire:child:base',
      'ready:child',
      'release:child',
      'release:base',
    ]);
  });
  it('resolves every reference embedded in a template and orders their targets first', async () => {
    const events: string[] = [];
    const a = resource('a', events);
    const b = resource('b', events);
    const child = resource('child', events, {
      inputs: { url: template`x://${ref(a, 'url')}:${ref(b, 'url')}/${'tail'}` },
    });
    await withSession({ child, a, b }, async () => {});
    expect(events.indexOf('acquire:child:x://a:b/tail')).toBeGreaterThan(events.indexOf('ready:b'));
    expect(events).toContain('acquire:child:x://a:b/tail');
  });
  it('bounds parallel acquisitions', async () => {
    const events: string[] = [];
    const gate = deferred<void>();
    const started = deferred<void>();
    let active = 0;
    let peak = 0;
    const hold = async () => {
      active++;
      peak = Math.max(peak, active);
      if (active === 2) started.resolve();
      await gate.promise;
      active--;
    };
    const run = withSession(
      {
        a: resource('a', events, { acquire: hold }),
        b: resource('b', events, { acquire: hold }),
        c: resource('c', events, { acquire: hold }),
      },
      async () => {},
      { concurrency: 2 },
    );
    await started.promise;
    expect(peak).toBe(2);
    expect(events).toEqual(['acquire:a:', 'acquire:b:']);
    gate.resolve();
    await run;
    expect(peak).toBe(2);
  });
  it('releases leases after readiness failure and preserves cleanup failures', async () => {
    const events: string[] = [];
    const base = resource('base', events, {
      release: async () => {
        throw new Error('cleanup');
      },
    });
    const bad = resource('bad', events, {
      inputs: { url: ref(base, 'url') },
      ready: async () => {
        throw new Error('deadline');
      },
    });
    try {
      await withSession({ base, bad }, async () => {});
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(ResourceError);
      if (!(error instanceof ResourceError)) throw error;
      expect(error.phase).toBe('ready');
      expect(error.cause).toEqual(new Error('deadline'));
      expect(error.cleanup[0]?.phase).toBe('release');
    }
    expect(events.slice(-2)).toEqual(['release:bad', 'release:base']);
  });
});

describe('resource deadlines', () => {
  it('times out readiness and releases the timed resource and its dependency', async () => {
    const events: string[] = [];
    const base = resource('base', events);
    const bad = {
      ...resource('bad', events, {
        inputs: { url: ref(base, 'url') },
        ready: () => new Promise<void>(() => {}),
      }),
      startupTimeoutMs: 20,
    };
    await expect(withSession({ base, bad }, async () => {})).rejects.toMatchObject({
      code: 'resource_failed',
      id: 'bad',
      phase: 'ready',
      cause: { code: 'timeout' },
    });
    expect(events.slice(-2)).toEqual(['release:bad', 'release:base']);
    expect(new ResourceError('bad', 'ready', new Error('x'))).toBeInstanceOf(TinfraError);
  });

  it('signals an in-flight acquisition at its deadline', async () => {
    const events: string[] = [];
    const base = resource('base', events);
    const bad: Resource = {
      ...resource('bad', events, { inputs: { url: ref(base, 'url') } }),
      startupTimeoutMs: 20,
      provider: {
        kind: 'test',
        ownership: 'owned',
        outputs: ['url'],
        acquire: async (_config, _inputs, { signal }) => {
          return new Promise<Lease<Record<string, string>>>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          });
        },
      },
    };
    await expect(withSession({ base, bad }, async () => {})).rejects.toMatchObject({
      code: 'resource_failed',
      id: 'bad',
      phase: 'acquire',
      cause: { code: 'timeout' },
    });
    expect(events).toContain('release:base');
  });
});

describe('isolated session leftovers', () => {
  it('lists isolated leftovers only when keep is enabled and releases both preparations', async () => {
    const events: string[] = [];
    const isolated = (id: string, keep?: 'on-failure'): Resource => ({
      ...resource(id, events),
      isolate: 'test',
      ...(keep ? { keep } : {}),
      isolation: {
        keeps: true,
        async prepare(outputs) {
          return {
            outputs,
            async kept() {
              events.push(`kept:${id}`);
              return [`url:${id}`];
            },
            async release() {
              events.push(`prepared-release:${id}`);
            },
          };
        },
        async fork(outputs) {
          return { outputs, keep: () => `url:${id}`, async release() {} };
        },
      },
    });
    await withSession(
      { ordinary: isolated('ordinary'), optedIn: isolated('opted-in', 'on-failure') },
      async (session) => {
        expect(await session.kept()).toEqual(['url:opted-in']);
      },
    );
    expect(events).not.toContain('kept:ordinary');
    expect(events).toContain('kept:opted-in');
    // What was prepared on a server goes before the server itself.
    for (const id of ['ordinary', 'opted-in']) {
      const prepared = events.indexOf(`prepared-release:${id}`);
      expect(prepared).toBeGreaterThan(-1);
      expect(prepared).toBeLessThan(events.indexOf(`release:${id}`));
    }
  });
});

describe('session cleanup', () => {
  it('cleans up after a later acquire fails', async () => {
    const events: string[] = [];
    const base = resource('base', events);
    const bad = resource('bad', events, {
      inputs: { url: ref(base, 'url') },
      acquire: async () => {
        throw new Error('failed');
      },
    });
    await expect(withSession({ base, bad }, async () => {})).rejects.toMatchObject({
      id: 'bad',
      phase: 'acquire',
    });
    expect(events).toContain('release:base');
  });
  it('waits for an aborted in-flight acquire and releases its lease', async () => {
    const events: string[] = [];
    const gate = deferred<void>();
    const started = deferred<void>();
    const controller = new AbortController();
    const run = withSession(
      {
        a: resource('a', events, {
          acquire: async () => {
            started.resolve();
            await gate.promise;
          },
        }),
      },
      async () => {},
      { signal: controller.signal },
    );
    await started.promise;
    controller.abort(new Error('cancelled'));
    gate.resolve();
    await expect(run).rejects.toMatchObject({ id: 'a', phase: 'ready' });
    expect(events).toContain('release:a');
  });
  it('releases with a live signal after a failure and after cancellation', async () => {
    const live: boolean[] = [];
    const record = async (signal: AbortSignal) => {
      live.push(!signal.aborted);
    };
    const events: string[] = [];
    const a = resource('a', events, { release: record });
    const bad = resource('bad', events, {
      inputs: { url: ref(a, 'url') },
      ready: async () => {
        throw new Error('bad');
      },
    });
    await expect(withSession({ a, bad }, async () => {})).rejects.toMatchObject({ id: 'bad' });
    const controller = new AbortController();
    const run = withSession(
      { a: resource('a', events, { release: record }) },
      async () => {
        controller.abort(new Error('cancelled'));
        await new Promise(() => {});
      },
      { signal: controller.signal },
    );
    await expect(run).rejects.toThrow('cancelled');
    expect(live).toEqual([true, true]);
  });
  it('does not release borrowed resources and surfaces release-only failures', async () => {
    const events: string[] = [];
    const borrowed = resource('borrowed', events, { borrowed: true });
    const owned = resource('owned', events, {
      release: async () => {
        throw new Error('release');
      },
    });
    await expect(withSession({ borrowed, owned }, async () => {})).rejects.toMatchObject({
      id: 'owned',
      phase: 'release',
    });
    expect(events).not.toContain('release:borrowed');
  });
  it('fails active use when a resource dies', async () => {
    const events: string[] = [];
    const failed = deferred<never>();
    const useStarted = deferred<void>();
    const run = withSession({ a: resource('a', events, { failed: failed.promise }) }, async () => {
      useStarted.resolve();
      return new Promise<never>(() => {});
    });
    await useStarted.promise;
    failed.reject(new Error('died'));
    await expect(run).rejects.toMatchObject({ id: 'a', phase: 'ready' });
    expect(events).toContain('release:a');
  });
});
