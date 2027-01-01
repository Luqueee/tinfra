import { expect, expectTypeOf, it } from 'vitest';
import { external } from '../../../../src/infrastructure';
import { tinfra } from '../../../../src/runtime/environment';
import type { Runner } from '../../../../src/runtime/environment';

type Body = (context?: { readonly signal?: AbortSignal }) => unknown;

interface View {
  readonly id: number;
  readonly signal: AbortSignal;
  call(): Promise<string>;
  [Symbol.asyncDispose](): Promise<void>;
}

/** A client whose calls stay pending until the signal of their view aborts. */
function fake(options: { failDisposal?: boolean; failView?: () => boolean } = {}) {
  const events: string[] = [];
  let next = 0;
  let clients = 0;
  const factory = Object.assign(
    async () => {
      events.push(`client ${++clients}`);
      return { shared: true, [Symbol.asyncDispose]: async () => void events.push('client closed') };
    },
    {
      scoped(_client: { shared: boolean }, { signal }: { readonly signal: AbortSignal }): View {
        if (options.failView?.()) throw new Error('no view');
        const id = ++next;
        events.push(`view ${id}`);
        return {
          id,
          signal,
          call: () =>
            new Promise((_, reject) => {
              signal.addEventListener('abort', () =>
                reject(new DOMException('ended', 'AbortError')),
              );
            }),
          [Symbol.asyncDispose]: async () => {
            events.push(`view ${id} closed`);
            if (options.failDisposal) throw new Error('stuck view');
          },
        };
      },
    },
  );
  const api = tinfra.bind('api', external({ url: 'http://example.test' }), { client: factory });
  return { events, api };
}

/** A runner that runs the file by hand. */
function fakeRunner() {
  const tests: Body[] = [];
  const hooks: (() => unknown)[] = [];
  const declare = (_name: string, _options: object, fn: Body) => void tests.push(fn);
  const runner: Runner = {
    test: Object.assign(declare, { skip: declare, only: declare }),
    connection: () => undefined,
    afterAll: (fn) => void hooks.push(fn),
  };
  const end = async () => {
    for (const hook of hooks) await hook();
  };
  return { runner, tests, end };
}

it('gives every test its view of one client, and ends only its own calls', async () => {
  const { events, api } = fake();
  {
    await using host = await api.runtime.session(['api']);
    const suite = await host.suite(['api']);
    const first = await suite.test(['api']);
    const second = await suite.test(['api']);
    const one = first.values.api.client;
    expectTypeOf(one).toEqualTypeOf<View>();
    const two = second.values.api.client;
    const pending = two.call();
    const ended = one.call().catch((error: unknown) => String(error));
    expect([one.id, two.id]).toEqual([2, 3]);
    await first.close();
    expect(await ended).toContain('AbortError');
    expect(two.signal.aborted).toBe(false);
    await second.close();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  }
  expect(events).toEqual([
    'client 1',
    'view 1',
    'view 2',
    'view 3',
    'view 2 closed',
    'view 3 closed',
    'view 1 closed',
    'client closed',
  ]);
});

it('keeps one view for a direct session, and gives the factories of longer values the client', async () => {
  const { events, api } = fake();
  const project = api
    .value('shared', (values) => values.api.client.shared, { needs: ['api'], scope: 'session' })
    .value('perTest', (values) => values.api.client.id, { needs: ['api'], scope: 'test' })
    .with({});
  await using session = await project.runtime.session(['api', 'shared']);
  const suite = await session.suite(['api']);
  expect(suite.values.api.client).toBe(session.values.api.client);
  expect(session.values.shared).toBe(true);
  await using test = await session.test(['perTest', 'api']);
  expect(test.values.perTest).toBe(test.values.api.client.id);
  expect(test.values.api.client).not.toBe(session.values.api.client);
  expect(events.filter((event) => event.startsWith('client'))).toEqual(['client 1']);
});

it('fails only the test whose view could not be made', async () => {
  let failing = true;
  const { events, api } = fake({ failView: () => failing });
  await expect(api.start({ needs: ['api'] })).rejects.toThrow('no view');
  failing = false;
  await using script = await api.start({ needs: ['api'] });
  expect(script.values.api.client.id).toBe(1);
  expect(events).toContain('client closed');
});

it('reports a view that cannot be disposed, after closing the client', async () => {
  const { events, api } = fake({ failDisposal: true });
  const script = await api.start({ needs: ['api'] });
  const error: unknown = await Promise.resolve(script[Symbol.asyncDispose]()).catch(
    (cause: unknown) => cause,
  );
  expect(error).toMatchObject({ message: 'stuck view' });
  expect(events.at(-1)).toBe('client closed');
});

it('aborts the view when the runner ends the test, before its scope closes', async () => {
  const { api } = fake();
  const { runner, tests, end } = fakeRunner();
  const ending = new AbortController();
  const seen: string[] = [];
  api.test(runner)('timed out', { needs: ['api'] }, async ({ api: { client } }) => {
    const pending = client.call().catch(() => seen.push('cancelled'));
    ending.abort(new Error('timeout'));
    await pending;
  });
  await tests[0]?.({ signal: ending.signal });
  await end();
  expect(seen).toEqual(['cancelled']);
});

it('gives `get` and the callback the same view, one per test', async () => {
  const { events, api } = fake();
  const { runner, tests, end } = fakeRunner();
  const test = api.test(runner);
  const ids: number[] = [];
  test('asks', { needs: [] }, async (_, { get }) => {
    const { client } = await get('api');
    expect((await get('api')).client).toBe(client);
    ids.push(client.id);
  });
  test('needs', { needs: ['api'] }, async ({ api: { client } }, { get }) => {
    expect((await get('api')).client).toBe(client);
    ids.push(client.id);
  });
  for (const body of tests) await body();
  await end();
  expect(ids).toEqual([1, 2]);
  expect(events).toEqual([
    'client 1',
    'view 1',
    'view 1 closed',
    'view 2',
    'view 2 closed',
    'client closed',
  ]);
});
