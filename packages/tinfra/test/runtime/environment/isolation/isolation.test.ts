import { createServer } from 'node:http';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { TinfraError, ref } from '../../../../src';
import { external } from '../../../../src/infrastructure';
import type { Isolation } from '../../../../src/runtime';
import type { Ref, Resource } from '../../../../src';
import { http } from '../../../../src/protocols/clients/http';
import { describe, expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';

type Outputs = { url: string };

/** An owned resource that can isolate itself and records every step in `log`. */
function database(
  log: string[],
  options: { port?: boolean; ownership?: 'owned' | 'borrowed'; url?: string } = {},
): Resource<Outputs> {
  let copies = 0;
  const isolation: Isolation = {
    async prepare(outputs, { session }) {
      log.push('prepare');
      return {
        outputs: { ...outputs, template: `${session.length > 0}` },
        release: async () => void log.push('release template'),
      };
    },
    async fork(outputs, { scope }) {
      const id = ++copies;
      log.push(`fork ${scope} ${id} from ${outputs['template']}`);
      return {
        outputs: { url: `${outputs['url']}/copy${id}` },
        release: async () => void log.push(`release copy${id}`),
      };
    },
  };
  return {
    kind: 'database',
    config: {},
    inputs: {},
    ...(options.port === false ? {} : { isolation }),
    provider: {
      kind: 'database',
      ownership: options.ownership ?? 'owned',
      outputs: ['url'],
      async acquire() {
        log.push('acquire');
        return {
          outputs: { url: options.url ?? 'db' },
          ready: async () => {},
          release: async () => void log.push('release db'),
        };
      },
    },
  };
}

function dependent(log: string[], reference: Ref<'url'>, fail = false): Resource<Outputs> {
  return {
    kind: 'service',
    config: {},
    inputs: { upstream: reference },
    provider: {
      kind: 'service',
      ownership: 'owned',
      outputs: ['url'],
      async acquire(_config, { upstream }, { id }) {
        log.push(`acquire ${id} with ${upstream}`);
        return {
          outputs: { url: `${upstream}/${id}` },
          async ready() {
            if (fail) throw new Error('not ready');
          },
          release: async () => void log.push(`release ${id}`),
        };
      },
    },
  };
}

async function serve(answer: string) {
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(answer));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const url = typeof address === 'object' && address ? `http://127.0.0.1:${address.port}` : '';
  return { url, close: () => new Promise((resolve) => server.close(resolve)) };
}

describe('isolation', () => {
  it('creates test clients from the isolated outputs and disposes them before the copy', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log), {
      isolate: 'test',
      clientScope: 'test',
      client: async (outputs: Readonly<Record<string, string>>) => ({
        url: outputs['url'],
        [Symbol.asyncDispose]: async () => void log.push(`client ${outputs['url']}`),
      }),
    });
    const session = await t.runtime.session(['db']);
    const first = await session.test(['db']);
    const second = await session.test(['db']);
    expect(first.values.db.client.url).toBe('db/copy1');
    expect(second.values.db.client.url).toBe('db/copy2');
    await first.close();
    expect(log.slice(-2)).toEqual(['client db/copy1', 'release copy1']);
    await session.close();
  });

  it('gives each test its own copy, removed when the test closes', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log), { isolate: 'test' });
    await using session = await t.runtime.session(['db']);
    const first = await session.test(['db']);
    const second = await session.test(['db']);
    expect(first.values.db.url).toBe('db/copy1');
    expect(second.values.db.url).toBe('db/copy2');
    await first.close();
    expect(log).toEqual([
      'acquire',
      'prepare',
      'fork test 1 from true',
      'fork test 2 from true',
      'release copy1',
    ]);
  });

  it('prepares once per session and removes everything, copies first, when it closes', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log), { isolate: 'test' });
    const session = await t.runtime.session(['db']);
    await session.test(['db']);
    await session.close();
    expect(log).toEqual([
      'acquire',
      'prepare',
      'fork test 1 from true',
      'release copy1',
      'release template',
      'release db',
    ]);
  });

  it('gives each suite one copy that its tests share', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log), { isolate: 'suite' });
    await using session = await t.runtime.session(['db']);
    const suite = await session.suite(['db']);
    const test = await suite.test(['db']);
    const other = await session.suite(['db']);
    expect(test.values.db.url).toBe('db/copy1');
    expect(suite.values.db.url).toBe('db/copy1');
    expect(other.values.db.url).toBe('db/copy2');
    await test.close();
    expect(log.filter((line) => line.startsWith('fork'))).toHaveLength(2);
    expect(log).not.toContain('release copy1');
  });

  it('prepares in the host and forks in a worker that only attaches to the outputs', async () => {
    const hostLog: string[] = [];
    const workerLog: string[] = [];
    const host = await tinfra.bind('db', database(hostLog), { isolate: 'test' }).runtime.host();
    const worker = tinfra.bind('db', database(workerLog), { isolate: 'test' });
    {
      await using session = await worker.runtime.session(['db'], { connection: host.connection });
      await using test = await session.test(['db']);
      expect(test.values.db.url).toBe('db/copy1');
    }
    expect(workerLog).toEqual(['fork test 1 from true', 'release copy1']);
    await host.close();
    expect(hostLog).toEqual(['acquire', 'prepare', 'release template', 'release db']);
  });

  it('keeps isolation when the resource is redefined with with()', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database([]), { isolate: 'test' }).with({ db: database(log) });
    await using session = await t.runtime.session(['db']);
    await using test = await session.test(['db']);
    expect(test.values.db.url).toBe('db/copy1');
  });

  it('does nothing without isolate', async () => {
    const log: string[] = [];
    await using session = await tinfra.bind('db', database(log)).runtime.session(['db']);
    await using test = await session.test(['db']);
    expect(test.values.db.url).toBe('db');
    expect(log).toEqual(['acquire']);
  });
});
it('gives an isolated client of an included project the output of the including one', async () => {
  const child = Object.assign(
    tinfra.bind('db', database([]), {
      isolate: 'test',
      client: async (
        _outputs: Readonly<Record<string, string>>,
        {
          outputRoot,
          outputProject,
        }: { readonly outputRoot: string; readonly outputProject?: string },
      ) => ({ outputRoot, outputProject }),
    }),
    { output: 'child-generated' },
  );
  const parent = Object.assign(tinfra.include('child', child), { output: 'parent-generated' });
  await using session = await parent.runtime.session(['child-db']);
  await using test = await session.test(['child-db']);
  expect(test.values['child-db'].client).toEqual({
    outputRoot: 'parent-generated',
    outputProject: undefined,
  });
});

describe('owned dependents of an isolated database', () => {
  it('starts transitive dependents in the worker and stops them before their database', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('db', database(log), { isolate: 'test' })
      .bind('billing', ({ db }) => dependent(log, ref(db, 'url')))
      .bind('checkout', ({ billing }) => dependent(log, ref(billing, 'url')));
    await using host = await t.runtime.host(['checkout'], { preload: ['checkout'] });
    expect(log).toEqual(['acquire', 'prepare']);
    await using session = await t.runtime.session(['checkout'], { connection: host.connection });
    expect(() => session.values.checkout).toThrow('starts per test');
    const test = await session.test(['checkout']);
    expect(test.values.checkout.url).toBe('db/copy1/billing/checkout');
    await test.close();
    expect(log.slice(2)).toEqual([
      'fork test 1 from true',
      'acquire billing with db/copy1',
      'acquire checkout with db/copy1/billing',
      'release checkout',
      'release billing',
      'release copy1',
    ]);
  });

  it('does not let a worker start a dependent excluded by host selection', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('db', database(log), { isolate: 'test' })
      .bind('api', ({ db }) => dependent(log, ref(db, 'url')));
    await using host = await t.runtime.host(['db'], { preload: ['db'] });
    await expect(t.runtime.session(['api'], { connection: host.connection })).rejects.toMatchObject(
      {
        code: 'missing_resource',
      },
    );
    expect(log).toEqual(['acquire', 'prepare']);
  });

  it('reuses a suite service across tests but not across suites', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('db', database(log), { isolate: 'suite' })
      .bind('api', ({ db }) => dependent(log, ref(db, 'url')));
    await using session = await t.runtime.session(['api']);
    const suite = await session.suite(['api']);
    const first = await suite.test(['api']);
    const second = await suite.test(['api']);
    const other = await session.suite(['api']);
    expect(first.values.api).toBe(second.values.api);
    expect(first.values.api.url).toBe('db/copy1/api');
    expect(other.values.api.url).toBe('db/copy2/api');
    await first.close();
    expect(log).not.toContain('release api');
  });

  it('uses the shorter scope when a service needs both suite and test resources', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('perSuite', database([], { url: 'suite-db' }), { isolate: 'suite' })
      .bind('perTest', database([], { url: 'test-db' }), { isolate: 'test' })
      .bind('billing', ({ perSuite }) => dependent(log, ref(perSuite, 'url')))
      .bind('checkout', ({ billing, perTest }) => ({
        ...dependent(log, ref(billing, 'url')),
        inputs: { upstream: ref(billing, 'url'), db: ref(perTest, 'url') },
      }));
    await using session = await t.runtime.session(['billing', 'checkout', 'perTest']);
    const suite = await session.suite(['billing', 'checkout', 'perTest']);
    const first = await suite.test(['checkout', 'perTest']);
    const second = await suite.test(['checkout', 'perTest']);
    expect(first.values.perTest.url).toBe('test-db/copy1');
    expect(second.values.perTest.url).toBe('test-db/copy2');
    expect(log).toEqual([
      'acquire billing with suite-db/copy1',
      'acquire checkout with suite-db/copy1/billing',
      'acquire checkout with suite-db/copy1/billing',
    ]);
  });

  it('stops a service that failed readiness before dropping its database', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('db', database(log), { isolate: 'test' })
      .bind('api', ({ db }) => dependent(log, ref(db, 'url'), true));
    await using session = await t.runtime.session(['api']);
    await expect(session.test(['api'])).rejects.toMatchObject({ code: 'resource_failed' });
    expect(log.slice(2)).toEqual([
      'fork test 1 from true',
      'acquire api with db/copy1',
      'release api',
      'release copy1',
    ]);
  });
});

describe('isolation of a resource with a client', () => {
  const text: StandardSchemaV1<unknown, string> = {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate: (value) =>
        typeof value === 'string' ? { value } : { issues: [{ message: 'Expected a string' }] },
    },
  };
  const contract = http.define({
    hello: { method: 'GET', path: '/hello', responses: { 200: text } },
  });

  it('builds the client from the private copy, not from the shared outputs', async () => {
    const shared = await serve('shared');
    const copy = await serve('private');
    const resource: Resource<Outputs> = {
      ...database([], { url: shared.url }),
      endpoints: { url: { protocol: 'http' } },
      isolation: {
        prepare: async (outputs) => ({ outputs, release: async () => {} }),
        fork: async () => ({ outputs: { url: copy.url }, release: async () => {} }),
      },
    };
    try {
      const t = tinfra.bind('api', resource, { client: http.bind(contract), isolate: 'test' });
      await using session = await t.runtime.session(['api']);
      await using test = await session.test(['api']);
      expect(await test.values.api.client.hello.call()).toBe('private');
    } finally {
      await Promise.all([shared.close(), copy.close()]);
    }
  });
});

const noop: Isolation = {
  prepare: async (outputs) => ({ outputs, release: async () => {} }),
  fork: async (outputs) => ({ outputs, release: async () => {} }),
};

describe('isolation that cannot work', () => {
  it('refuses a resource that cannot isolate itself', async () => {
    const t = tinfra.bind('db', database([], { port: false }), { isolate: 'test' });
    const error = await t.runtime.session(['db']).catch((cause: unknown) => cause);
    expect(error).toMatchObject({ code: 'isolation_unsupported' });
    expect(String(error)).toContain('cannot isolate itself');
  });

  it('refuses a borrowed resource before anything is created', async () => {
    const log: string[] = [];
    const t = tinfra.bind('db', database(log, { ownership: 'borrowed' }), { isolate: 'test' });
    await expect(t.runtime.session(['db'])).rejects.toMatchObject({
      code: 'isolation_unsupported',
    });
    expect(log).toEqual([]);
  });

  it('refuses a resource redefined with external()', async () => {
    const db: Resource = { ...external({ url: 'db' }), isolation: noop };
    const t = tinfra.bind('db', database([]), { isolate: 'test' }).with({ db });
    await expect(t.runtime.session(['db'])).rejects.toMatchObject({
      code: 'isolation_unsupported',
    });
  });

  it('refuses a borrowed dependent before anything starts', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('db', database(log), { isolate: 'test' })
      .bind('api', ({ db }) => ({ ...external({ url: '' }), inputs: { DB: ref(db, 'url') } }));
    const error = await t.runtime.session(['api']).catch((cause: unknown) => cause);
    expect(error).toMatchObject({ code: 'isolation_unsupported' });
    expect(String(error)).toContain('"api"');
    expect(log).toEqual([]);
  });

  it('refuses a longer-lived value that needs an isolated binding, and says why', () => {
    const t = tinfra.bind('db', database([]), { isolate: 'test' });
    const declare = () => t.value('seed', ({ db }) => db.url, { scope: 'suite', needs: ['db'] });
    expect(declare).toThrow(TinfraError);
    expect(declare).toThrow('for every test');
  });

  it('refuses a longer-lived value that needs a scoped service', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('db', database(log), { isolate: 'test' })
      .bind('api', ({ db }) => dependent(log, ref(db, 'url')))
      .value('seed', ({ api }) => api.url, { scope: 'suite', needs: ['api'] });
    await expect(t.runtime.session(['seed'])).rejects.toMatchObject({ code: 'scope_violation' });
    expect(log).toEqual([]);
  });

  it('gives run and start one environment: the client and the service that depends on it use the same copy', async () => {
    const log: string[] = [];
    const t = tinfra
      .bind('db', database(log), { isolate: 'test' })
      .bind('api', ({ db }) => dependent(log, ref(db, 'url')));
    const seen = await t.run({ needs: ['api', 'db'] }, async (_, { get }) => {
      const [api, db] = await get(['api', 'db']);
      const [again] = await get(['db']);
      return { api: api.url, db: db.url, again: again.url };
    });
    expect(seen).toEqual({ api: 'db/copy1/api', db: 'db/copy1', again: 'db/copy1' });
    expect(log.filter((line) => line.startsWith('fork'))).toEqual(['fork test 1 from true']);

    await using stack = await t.start({ needs: ['api'] });
    const [api] = await stack.get(['api']);
    const db = await stack.get('db');
    expect(api.url).toBe(`${db.url}/api`);
  });
});
