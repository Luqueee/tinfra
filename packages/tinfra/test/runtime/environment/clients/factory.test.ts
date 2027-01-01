import { external } from '../../../../src/infrastructure';
import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';

it('disposes the factory client before its owned resource, including on failure', async () => {
  const events: string[] = [];
  const resource = {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'http://example.test' },
        ready: async () => {},
        release: async () => void events.push('release'),
      }),
    },
  };
  const t = tinfra
    .bind('api', resource, {
      client: async (outputs) => ({
        url: outputs['url'],
        [Symbol.asyncDispose]: async () => void events.push('client'),
      }),
    })
    .value(
      'failure',
      () => {
        throw new Error('failure');
      },
      { scope: 'test', needs: ['api'] },
    );
  await expect(t.start({ needs: ['failure'] })).rejects.toThrow('failure');
  expect(events).toEqual(['client', 'release']);
  const first = await t.start({ needs: ['api'] });
  const second = await t.start({ needs: ['api'] });
  expect(first.values.api.client).not.toBe(second.values.api.client);
  await first[Symbol.asyncDispose]();
  await second[Symbol.asyncDispose]();
  expect(events).toEqual(['client', 'release', 'client', 'release', 'client', 'release']);
});

it('creates a separate test client without changing the shared resource lifetime', async () => {
  const events: string[] = [];
  const resource = {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url'],
      acquire: async () => {
        events.push('acquire');
        return {
          outputs: { url: 'shared' },
          ready: async () => {},
          release: async () => void events.push('release'),
        };
      },
    },
  };
  let next = 0;
  const project = tinfra.bind('site', resource, {
    clientScope: 'test',
    client: async ({ url }) => {
      const id = ++next;
      events.push(`open:${url}:${id}`);
      return { id, [Symbol.asyncDispose]: async () => void events.push(`close:${id}`) };
    },
  });
  const session = await project.runtime.session(['site']);
  const suite = await session.suite(['site']);
  expect(session.values.site).toEqual({ url: 'shared' });
  expect(suite.values.site).toEqual({ url: 'shared' });
  const first = await suite.test(['site']);
  const second = await suite.test(['site']);
  expect(first.values.site.client.id).toBe(1);
  expect(second.values.site.client.id).toBe(2);
  await first.close();
  await second.close();
  await session.close();
  expect(events).toEqual([
    'acquire',
    'open:shared:1',
    'open:shared:2',
    'close:1',
    'close:2',
    'release',
  ]);
});

it('cleans up a test client if another test value fails and keeps its option on with and include', async () => {
  const events: string[] = [];
  const project = tinfra
    .bind('site', external({ url: 'original' }), {
      clientScope: 'test',
      client: async ({ url }) => ({
        url,
        [Symbol.asyncDispose]: async () => void events.push(`closed:${url}`),
      }),
    })
    .with({ site: external({ url: 'replacement' }) });
  const included = tinfra.include('web', project).value(
    'failure',
    () => {
      throw new Error('test failure');
    },
    { scope: 'test', needs: ['web-site'] },
  );
  await expect(included.start({ needs: ['failure'] })).rejects.toThrow('test failure');
  expect(events).toEqual(['closed:replacement']);
});

it('creates clients in attached workers rather than in the host or session', async () => {
  let created = 0;
  const project = tinfra.bind('site', external({ url: 'shared' }), {
    clientScope: 'test',
    client: async () => ({ id: ++created }),
  });
  const host = await project.runtime.host(['site']);
  const session = await project.runtime.session(['site'], { connection: host.connection });
  expect(created).toBe(0);
  const test = await session.test(['site']);
  expect(test.values.site.client.id).toBe(1);
  await session.close();
  await host.close();
});

it('aborts a pending test client factory when start is cancelled', async () => {
  const controller = new AbortController();
  let start!: () => void;
  const ready = new Promise<void>((resolve) => {
    start = resolve;
  });
  let aborted = false;
  const project = tinfra.bind('site', external({ url: 'u' }), {
    clientScope: 'test',
    client: async (_outputs, { signal }) => {
      return new Promise<never>((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            aborted = true;
            reject(new Error('cancelled'));
          },
          { once: true },
        );
        start();
      });
    },
  });
  const pending = project.start({ needs: ['site'], signal: controller.signal });
  await ready;
  controller.abort();
  await expect(pending).rejects.toBeDefined();
  expect(aborted).toBe(true);
});

it('passes the configured output root to session and test-scoped clients', async () => {
  const project = Object.assign(
    tinfra
      .bind('shared', external({ url: 'http://localhost' }), {
        client: async (_outputs, { outputRoot }) => outputRoot,
      })
      .bind('perTest', external({ url: 'http://localhost' }), {
        clientScope: 'test',
        client: async (_outputs, { outputRoot }) => outputRoot,
      }),
    { output: 'generated' },
  );
  const derived = project
    .with({ shared: external({ url: 'http://localhost' }) })
    .testing({ inferNeeds: false });
  const session = await derived.runtime.session(['shared', 'perTest']);
  const suite = await session.suite(['shared', 'perTest']);
  const test = await suite.test(['shared', 'perTest']);
  expect(session.values.shared.client).toBe('generated');
  expect(test.values.perTest.client).toBe('generated');
  await test.close();
  await session.close();
});

/** An owned resource whose events say whether each close ran while it was still up. */
function watched() {
  const events: string[] = [];
  let up = false;
  const resource = {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url'],
      acquire: async () => {
        up = true;
        return {
          outputs: { url: 'shared' },
          ready: async () => {},
          release: async () => {
            up = false;
            events.push('release');
          },
        };
      },
    },
  };
  const closed = (what: string) => () =>
    void events.push(`close ${what} ${up ? 'up' : 'released'}`);
  return { resource, events, closed };
}

it('gives the test-scoped client of a script, made once, to its test values only', async () => {
  const { resource, events, closed } = watched();
  let created = 0;
  const project = tinfra
    .bind('site', resource, {
      clientScope: 'test',
      client: async () => ({
        id: ++created,
        [Symbol.asyncDispose]: async () => closed('client')(),
      }),
    })
    .value('perSession', ({ site }) => ({ ...site }), {
      scope: 'session',
      needs: ['site'],
      dispose: closed('session'),
    })
    .value('perSuite', ({ site }) => ({ ...site }), {
      scope: 'suite',
      needs: ['site'],
      dispose: closed('suite'),
    })
    .value('perTest', ({ site }) => site.client, {
      scope: 'test',
      needs: ['site'],
      dispose: closed('test'),
    });
  await project.run({ needs: [] }, async (_values, { get }) => {
    // The session value first: it is what starts the resource.
    const session = await get('perSession');
    const [suite, client, site] = await get(['perSuite', 'perTest', 'site']);
    const [siteAgain, clientAgain, sessionAgain] = await get(['site', 'perTest', 'perSession']);
    expect(session).toEqual({ url: 'shared' });
    expect(suite).toEqual({ url: 'shared' });
    expect(client).toBe(site.client);
    expect(siteAgain.client).toBe(site.client);
    expect(clientAgain).toBe(client);
    expect(sessionAgain).toBe(session);
  });
  expect(created).toBe(1);
  expect(events.slice(0, -1).toSorted()).toEqual([
    'close client up',
    'close session up',
    'close suite up',
    'close test up',
  ]);
  expect(events.at(-1)).toBe('release');
});

it.each<{ scope: string; options: { readonly clientScope?: 'test' } }>([
  { scope: 'test', options: { clientScope: 'test' } },
  { scope: 'session', options: {} },
])(
  'cancels the $scope client factory a script waits for, leaving no work behind',
  async ({ options }) => {
    const { resource, events } = watched();
    const controller = new AbortController();
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => {
      started = resolve;
    });
    const project = tinfra.bind('site', resource, {
      ...options,
      client: async (_outputs, { signal }) =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              events.push('cancelled');
              reject(new Error('cancelled'));
            },
            { once: true },
          );
          started();
        }),
    });
    const running = project.run(
      { needs: [], signal: controller.signal },
      async (_values, { get }) => {
        await get('site');
        events.push('used');
      },
    );
    await waiting;
    controller.abort(new Error('stop it'));
    await expect(running).rejects.toThrow('stop it');
    expect(events).toEqual(['cancelled', 'release']);
  },
  10_000,
);

/** Binds `site` with a test client factory that ignores its signal and answers a turn after it. */
function lateClient() {
  const { resource, events, closed } = watched();
  let started!: () => void;
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  const project = tinfra.bind('site', resource, {
    clientScope: 'test',
    client: (_outputs, { signal }) =>
      new Promise<AsyncDisposable>((resolve) => {
        const late = () => resolve({ [Symbol.asyncDispose]: async () => closed('client')() });
        signal.addEventListener('abort', () => setImmediate(late), { once: true });
        started();
      }),
  });
  return { project, events, waiting };
}

it('disposes a test client that arrives after its session began to close', async () => {
  const { project, events, waiting } = lateClient();
  const session = await project.runtime.session(['site']);
  const test = session.test(['site']);
  const outcome = expect(test).rejects.toBeDefined();
  await waiting;
  await session.close();
  await outcome;
  expect(events).toEqual(['close client up', 'release']);
});

it('disposes a test client that arrives after its start was cancelled', async () => {
  const { project, events, waiting } = lateClient();
  const controller = new AbortController();
  const starting = project.start({ needs: ['site'], signal: controller.signal });
  const outcome = expect(starting).rejects.toBeDefined();
  await waiting;
  controller.abort(new Error('stop it'));
  await outcome;
  expect(events).toEqual(['close client up', 'release']);
});

it('closes and says so when a cancelled test client factory never settles', async () => {
  const { resource, events } = watched();
  let started!: () => void;
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  const project = tinfra
    .bind('site', resource, {
      clientScope: 'test',
      client: () => {
        started();
        return new Promise<never>(() => {});
      },
    })
    .configure({ cleanupTimeoutMs: 50 });
  const session = await project.runtime.session(['site']);
  const outcome = session.test(['site']).then(
    () => undefined,
    (error: unknown) => error,
  );
  await waiting;
  await expect(session.close()).rejects.toThrow('was not released within 50 ms');
  expect(await outcome).toBeDefined();
  expect(events).toEqual(['release']);
});

it('tells the failure of a test client factory once, not again at its release', async () => {
  const { resource, events } = watched();
  const cause = new Error('factory failed');
  const project = tinfra.bind('site', resource, {
    clientScope: 'test',
    client: () => Promise.reject(cause),
  });
  const session = await project.runtime.session(['site']);
  await expect(session.test(['site'])).rejects.toBe(cause);
  await session.close();
  expect(events).toEqual(['release']);
});
