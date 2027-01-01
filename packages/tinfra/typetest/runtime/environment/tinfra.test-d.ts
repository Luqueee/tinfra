import type { StandardSchemaV1 } from '@standard-schema/spec';
import { http } from '../../../src/protocols/clients/http';
import type { HttpClient } from '../../../src/protocols/clients/http';
import { external, service } from '../../../src/infrastructure';
import { ref, generated } from '../../../src';
import { expectTypeOf } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import type { ServiceSource } from '../../../src/runtime/environment/config';

const idSchema: StandardSchemaV1<{ readonly id: string }, { readonly id: string }> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) => ({ value: { id: String(value) } }),
  },
};
const nameSchema: StandardSchemaV1<unknown, string> = {
  '~standard': { version: 1, vendor: 'test', validate: (value) => ({ value: String(value) }) },
};

const t = tinfra
  .bind('db', external({ url: 'postgres://db' }))
  .bind('api', ({ db }) =>
    service({ command: ['api'], env: { DB: ref(db, 'url') }, ready: { type: 'http', path: '/' } }),
  )
  .value('length', ({ db }) => db.url.length, { scope: 'test', needs: ['db'] })
  .value('suiteValue', () => 'shared', { scope: 'suite' });

const env = await t.start({ needs: ['api', 'length'] });
expectTypeOf(env.values.api).toEqualTypeOf<Readonly<{ url: string; log: string }>>();
expectTypeOf(env.values.length).toEqualTypeOf<number>();
expectTypeOf(env.values).not.toHaveProperty('db');
expectTypeOf(await env.get('db')).toEqualTypeOf<Readonly<{ url: string }>>();

// @ts-expect-error -- not a bound name
void t.start({ needs: ['missing'] });
// @ts-expect-error -- attaching to outputs is a capability of runtime.session
void t.start({ needs: ['api'], outputs: {} });

tinfra.bind('db', external({ url: 'u' })).bind('api', ({ db }) => {
  // @ts-expect-error -- the db resource has no such output
  void ref(db, 'urll');
  return service({ command: ['x'], ready: { type: 'http', path: '/' } });
});

tinfra.bind('db', external({ url: 'u' })).value(
  'x',
  (given) => {
    expectTypeOf(given).not.toHaveProperty('db');
    return 1;
  },
  { scope: 'test', needs: [] },
);

tinfra
  .value('perTest', () => 1, { scope: 'test' })
  // @ts-expect-error -- a suite value cannot need a test value: it lives longer
  .value('perSuite', () => 2, { scope: 'suite', needs: ['perTest'] });

const session = await t.runtime.session(['api']);
const test = await session.test(['api']);
expectTypeOf(test.values.api).toEqualTypeOf<Readonly<{ url: string; log: string }>>();

// @ts-expect-error -- a project opens a session through runtime; suites and tests are opened inside it
void t.runtime.suite(['api']);

// @ts-expect-error -- a test scope has nothing inside it
void test.test(['api']);

// A contract adds a typed `client` to the outputs of the service.
const users = http.define({
  getUser: {
    method: 'GET',
    path: '/users/{id}',
    input: { path: idSchema },
    responses: { 200: nameSchema },
  },
});
const withContract = tinfra.bind(
  'api',
  service({
    command: ['api'],
    ready: { type: 'http', path: '/' },
    endpoints: { url: { protocol: 'http' } },
  }),
  { client: http.bind(users) },
);
const typed = await withContract.start({ needs: ['api'] });
expectTypeOf(typed.values.api.url).toEqualTypeOf<string>();
expectTypeOf(typed.values.api.client).toEqualTypeOf<HttpClient<typeof users>>();
// @ts-expect-error -- 'nothing' is not an operation of the contract
void typed.values.api.client.nothing.call();
const plain = await t.start({ needs: ['api'] });
expectTypeOf(plain.values.api).not.toHaveProperty('client');

interface GeneratedClient {
  getUser(input: { path: { id: string } }): Promise<string>;
}
const generatedContract = generated<GeneratedClient>({ definitions: {}, operations: [] });
const source: ServiceSource = {
  kind: 'express',
  root: '.',
  entry: 'app.ts',
  operation: { id: 'getUser', path: '/users/:id' },
};
const generatedProject = tinfra.bind('api', external({ url: 'u' }), {
  contract: generatedContract,
  source,
});
const generatedEnv = await generatedProject.start({ needs: ['api'] });
expectTypeOf(generatedEnv.values.api.client).toEqualTypeOf<GeneratedClient>();
expectTypeOf<keyof typeof generatedEnv.values.api.client>().toEqualTypeOf<keyof GeneratedClient>();
const sourceOnly = await tinfra
  .bind('api', external({ url: 'u' }), { source })
  .start({ needs: ['api'] });
expectTypeOf(sourceOnly.values.api).not.toHaveProperty('client');

tinfra.bind('pets', external({ url: 'u' }), { source: { kind: 'typespec', entry: 'main.tsp' } });
// @ts-expect-error -- a typespec source names one entry, not files
tinfra.bind('pets', external({ url: 'u' }), { source: { kind: 'typespec', files: ['main.tsp'] } });

const scopedClient = tinfra.bind('site', external({ url: 'u' }), {
  clientScope: 'test',
  client: async (_outputs, { signal }) => ({ signal, open: () => 'page' }),
});
const clientSession = await scopedClient.runtime.session(['site']);
expectTypeOf(clientSession.values.site).not.toHaveProperty('client');
const clientSuite = await clientSession.suite(['site']);
expectTypeOf(clientSuite.values.site).not.toHaveProperty('client');
const clientTest = await clientSuite.test(['site']);
expectTypeOf(clientTest.values.site.client.open()).toEqualTypeOf<'page'>();
scopedClient.value(
  'suiteHelper',
  ({ site }) => {
    expectTypeOf(site).not.toHaveProperty('client');
  },
  { scope: 'suite', needs: ['site'] },
);
scopedClient.value('testHelper', ({ site }) => site.client.open(), {
  scope: 'test',
  needs: ['site'],
});

const ran = await t.run({ needs: ['api'] }, async (values, { get, signal }) => {
  expectTypeOf(values.api).toEqualTypeOf<Readonly<{ url: string; log: string }>>();
  expectTypeOf(values).not.toHaveProperty('length');
  expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
  const [api, length] = await get(['api', 'length']);
  expectTypeOf(api).toEqualTypeOf<Readonly<{ url: string; log: string }>>();
  expectTypeOf(length).toEqualTypeOf<number>();
  expectTypeOf(await get('api')).toEqualTypeOf<Readonly<{ url: string; log: string }>>();
  // @ts-expect-error -- not a bound name
  void get('missing');
  return 1;
});
expectTypeOf(ran).toEqualTypeOf<number>();
expectTypeOf(await t.run({ needs: [] }, () => 'sync')).toEqualTypeOf<string>();
// @ts-expect-error -- needs are explicit
void t.run({}, () => {});

await using lab = await t.start({ needs: [] });
expectTypeOf(lab.values).not.toHaveProperty('api');
const [first, size, again] = await lab.get(['db', 'length', 'db']);
expectTypeOf(first).toEqualTypeOf<Readonly<{ url: string }>>();
expectTypeOf(size).toEqualTypeOf<number>();
expectTypeOf(again).toEqualTypeOf<Readonly<{ url: string }>>();
expectTypeOf(await lab.close()).toEqualTypeOf<void>();
// @ts-expect-error -- not a bound name
void lab.get('missing');
// @ts-expect-error -- a tuple names bindings too
void lab.get(['db', 'missing']);
