import { open, ResourceError, TinfraError, ref } from '../../../src';
import { container } from '../../../src/infrastructure';
import type { ContainerPlugin } from '../../../src/runtime';
import type { Ref, Resource } from '../../../src';
import { describe, expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import type { Bindings, Tinfra } from '../../../src/runtime/environment';

type Outputs = { url: string; seen: string };

/** An owned resource that records its lifecycle and echoes the inputs it received. */
function probe(
  log: string[],
  name: string,
  inputs: Record<string, string | Ref> = {},
  fails = false,
): Resource<Outputs> {
  return {
    kind: 'probe',
    config: {},
    inputs,
    provider: {
      kind: 'probe',
      ownership: 'owned',
      outputs: ['url', 'seen'],
      async acquire(_config, received) {
        if (fails) throw new Error(`${name} cannot start`);
        log.push(`acquire ${name}`);
        return {
          outputs: { url: `url:${name}`, seen: Object.values(received).join(',') },
          ready: async () => {},
          release: async () => {
            log.push(`release ${name}`);
          },
        };
      },
    },
  };
}

/** The same object seen without its binding names, as JavaScript callers see it. */
function untyped(t: Tinfra<Bindings>): {
  start(options: { readonly needs: readonly string[] }): Promise<unknown>;
  with(overrides: Record<string, unknown>): unknown;
  bind(name: string, factory: () => unknown, options: Readonly<Record<string, unknown>>): unknown;
} {
  return t;
}

function fakePlatform(runs: string[]): ContainerPlugin {
  return {
    capability: 'containers',
    async run(spec) {
      runs.push(spec.image);
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports: { 5432: 40000 },
        exec: async () => ({ exitCode: 0, stdout: '' }),
        logs: async () => '',
        remove: async () => {},
      };
    },
    build: async () => 'built',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
}

function project(log: string[]) {
  return tinfra
    .bind('db', probe(log, 'db'))
    .bind('cache', probe(log, 'cache'))
    .bind('api', ({ db }) => probe(log, 'api', { DB: ref(db, 'url') }));
}

class Counter {
  readonly label = 'requests';
  #count = 0;
  next() {
    this.#count += 1;
    return this.#count;
  }
}

describe('open', () => {
  it('disposes once without mutating outputs, even with an output named close', async () => {
    const outputs = Object.freeze({ close: 'http://localhost:14000', url: 'http://localhost' });
    const released: string[] = [];
    const source = probe([], 'api');
    const resource = {
      ...source,
      provider: {
        ...source.provider,
        outputs: ['close', 'url'],
        acquire: async () => ({
          outputs,
          ready: async () => {},
          release: async () => {
            released.push('api');
          },
        }),
      },
    };
    {
      await using instance = await open(resource);
      expect(instance.close).toBe(outputs.close);
      await instance[Symbol.asyncDispose]();
    }
    expect(released).toEqual(['api']);
    expect(Symbol.asyncDispose in outputs).toBe(false);
  });

  it('refuses references and ordering dependencies before acquiring either end', async () => {
    const log: string[] = [];
    const db = probe(log, 'db');
    await expect(open(probe(log, 'api', { DB: ref(db, 'url') }))).rejects.toMatchObject({
      code: 'unknown_binding',
    });
    await expect(open({ ...probe(log, 'api'), dependsOn: [db] })).rejects.toMatchObject({
      code: 'unknown_binding',
    });
    expect(log).toEqual([]);
  });

  it('keeps the original receiver of a frozen local controller and releases its lease', async () => {
    const released: string[] = [];
    const source = probe(released, 'counter');
    const local: Resource<Outputs, unknown, Counter> = {
      ...source,
      provider: {
        ...source.provider,
        local: true,
        async acquire(...args) {
          const view = new Counter();
          Object.freeze(view);
          return { ...(await source.provider.acquire(...args)), view };
        },
      },
    };
    {
      await using counter = await open(local);
      expect(counter).toBeInstanceOf(Counter);
      expect(Object.keys(counter)).toEqual(['label']);
      expect(counter.next()).toBe(1);
      expect(counter.next()).toBe(2);
    }
    expect(released).toEqual(['acquire counter', 'release counter']);
  });

  it('keeps a callable local view callable and forwards writes to its owner', async () => {
    const source = probe([], 'counter');
    const view = Object.assign((n: number): number => n * view.factor, { factor: 2 });
    const local: Resource<Outputs, unknown, typeof view> = {
      ...source,
      provider: {
        ...source.provider,
        local: true,
        async acquire(...args) {
          return { ...(await source.provider.acquire(...args)), view };
        },
      },
    };
    await using counter = await open(local);
    expect(counter(3)).toBe(6);
    counter.factor = 3;
    expect(counter(3)).toBe(9);
    expect(view.factor).toBe(3);
  });
  it('keeps provider and release errors together when opening fails', async () => {
    const cause = new TinfraError('unavailable', 'not ready');
    const stuck = new Error('not released');
    const base = probe([], 'api');
    const instance = open({
      ...base,
      provider: {
        ...base.provider,
        acquire: async () => ({
          outputs: { url: 'url:api', seen: '' },
          ready: async () => {
            throw cause;
          },
          release: async () => {
            throw stuck;
          },
        }),
      },
    });
    const failure: unknown = await instance.catch((error: unknown) => error);
    expect(ResourceError.is(failure)).toBe(true);
    expect(failure).toMatchObject({ cause, cleanup: [{ phase: 'release', cause: stuck }] });
  });
});

describe('start', () => {
  it('acquires what was asked and what it references, and releases in reverse order', async () => {
    const log: string[] = [];
    {
      await using env = await project(log).start({ needs: ['api'] });
      expect(env.values.api.seen).toBe('url:db');
      expect(log).toEqual(['acquire db', 'acquire api']);
    }
    expect(log).toEqual(['acquire db', 'acquire api', 'release api', 'release db']);
  });

  it('rejects unknown names before acquiring anything', async () => {
    const log: string[] = [];
    await expect(untyped(project(log)).start({ needs: ['missing'] })).rejects.toThrow(
      'Unknown binding "missing"',
    );
    expect(log).toEqual([]);
  });

  it('releases what was acquired when a later resource fails', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('db', probe(log, 'db'))
      .bind('api', ({ db }) => probe(log, 'api', { DB: ref(db, 'url') }, true));
    await expect(t.start({ needs: ['api'] })).rejects.toMatchObject({
      id: 'api',
      phase: 'acquire',
    });
    expect(log).toEqual(['acquire db', 'release db']);
  });
  it('keeps the timeout on a redefined binding and releases all acquired resources', async () => {
    const log: string[] = [];
    const base = probe(log, 'base');
    const slow = probe(log, 'slow', { db: ref(base, 'url') });
    const replacement: Resource<Outputs> = {
      ...slow,
      provider: {
        ...slow.provider,
        async acquire(config, inputs, context) {
          const lease = await slow.provider.acquire(config, inputs, context);
          return { ...lease, ready: () => new Promise<void>(() => {}) };
        },
      },
    };
    const t = tinfra
      .bind('db', base, { timeoutMs: 500 })
      .bind('api', slow, { timeoutMs: 20 })
      .with({ api: replacement });
    await expect(t.start({ needs: ['api'] })).rejects.toMatchObject({
      code: 'resource_failed',
      id: 'api',
      phase: 'ready',
      cause: { code: 'timeout' },
    });
    expect(log).toEqual(['acquire base', 'acquire slow', 'release slow', 'release base']);
  });

  it('reports binding failures with stable codes', async () => {
    const t = project([]);
    await expect(untyped(t).start({ needs: ['missing'] })).rejects.toMatchObject({
      code: 'unknown_binding',
    });
    try {
      t.bind('db', probe([], 'duplicate'));
    } catch (error) {
      expect(error).toBeInstanceOf(TinfraError);
      expect(error).toMatchObject({ code: 'name_taken' });
    }
  });
});

describe('with', () => {
  it('re-points dependents to the redefined binding and leaves the parent alone', async () => {
    const log: string[] = [];
    const parent = project(log);
    const child = parent.with({ db: probe(log, 'other-db') });
    {
      await using env = await child.start({ needs: ['api'] });
      expect(env.values.api.seen).toBe('url:other-db');
    }
    {
      await using env = await parent.start({ needs: ['api'] });
      expect(env.values.api.seen).toBe('url:db');
    }
  });

  it('refuses to redefine what is not bound or to change a resource into a value', () => {
    const t = project([]);
    expect(() => untyped(t).with({ nope: probe([], 'x') })).toThrow('"nope": it is not bound');
    expect(() => untyped(t).with({ db: 42 })).toThrow('redefine it with a resource or a factory');
  });
});

describe('composition', () => {
  it('refuses a name that is already bound in the same scope', () => {
    expect(() => project([]).bind('db', probe([], 'again'))).toThrow('already exists');
  });

  it('passes the container platform to resources and refuses a second one', async () => {
    const runs: string[] = [];
    const t = tinfra
      .use(fakePlatform(runs))
      .bind(
        'box',
        container({ image: 'busybox', port: 5432, ready: { type: 'exec', command: ['true'] } }),
      );
    {
      await using env = await t.start({ needs: ['box'] });
      expect(env.values.box.address).toBe('127.0.0.1:40000');
    }
    expect(runs).toEqual(['busybox']);
    expect(() => t.use(fakePlatform(runs))).toThrow(
      expect.objectContaining({ code: 'capability_registered' }),
    );
    const other: string[] = [];
    await using _ = await t.with({}, { plugins: [fakePlatform(other)] }).start({ needs: ['box'] });
    expect(other).toEqual(['busybox']);
  });

  it('leaves the receiver without the capability that `use` registered on its result', async () => {
    const base = tinfra.bind(
      'box',
      container({ image: 'busybox', port: 5432, ready: { type: 'exec', command: ['true'] } }),
    );
    const runs: string[] = [];
    const withPlatform = base.use(fakePlatform(runs));
    expect(withPlatform).not.toBe(base);
    await expect(base.start({ needs: ['box'] })).rejects.toThrow();
    await using _ = await withPlatform.start({ needs: ['box'] });
    expect(runs).toEqual(['busybox']);
  });

  it('says what is missing when a resource needs a platform nobody registered', async () => {
    const t = tinfra.bind('box', container({ image: 'busybox' }));
    const error = await t.start({ needs: ['box'] }).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(Error);
    expect(String(error instanceof Error ? error.cause : '')).toContain('capabilities.containers');
  });
});
