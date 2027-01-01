import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  generated,
  TinfraError as FacadeTinfraError,
  tinfra,
  ref as facadeRef,
  CycleError,
  TinfraError,
  ref,
  ResourceError,
  withSession,
} from 'tinfra';
import {
  ComposeError,
  compose,
  mongo,
  mysql,
  postgres,
  redis,
  container as facadeContainer,
  external as facadeExternal,
  service as facadeService,
  container,
  external,
  service,
} from 'tinfra/resources';
import { docker, testcontainers } from 'tinfra/engines';
import { isRow } from 'tinfra/protocols';
import {
  checkResourceSpec,
  defineComponentResource,
  defineContainerResource,
  handle as facadeHandle,
  handle,
  drivers,
  conformance,
} from 'tinfra/adapters';
import { infra } from 'tinfra/project';
import { nodeTest } from 'tinfra/node-test';
import { vitest } from 'tinfra/vitest';

const functions = [
  ref,
  handle,
  isRow,
  container,
  external,
  infra.select,
  service,
  infra.reapOrphans,
  drivers.relationalClient,
  drivers.relationalSchemaSource,
  conformance.container,
  conformance.relational,
  defineComponentResource,
  defineContainerResource,
  checkResourceSpec,
  docker,
  testcontainers,
];
for (const value of [...functions, postgres, redis, infra.plan, withSession])
  assert.equal(typeof value, 'function');
for (const runner of [vitest, nodeTest])
  assert.deepEqual(Object.keys(runner).toSorted(), ['afterAll', 'outputs', 'test']);
assert.ok([CycleError, ResourceError].every((type) => type.prototype instanceof TinfraError));
assert.equal(new TinfraError('x', 'y').code, 'x');
assert.equal(FacadeTinfraError, TinfraError);
assert.equal(typeof generated, 'function');
assert.deepEqual(infra.plan({}), []);
assert.equal(await withSession({}, async (session) => Object.keys(session.outputs).length), 0);

// A reference by binding is resolved against the environment it is planned in.
const api = service({
  command: ['unused'],
  env: { DATABASE_URL: ref(handle('db'), 'url') },
  ready: { type: 'http', path: '/health' },
});
assert.deepEqual(infra.plan({ api, db: external({ url: 'postgres://staging/app' }) }), [
  ['db'],
  ['api'],
]);
assert.throws(() => infra.plan({ api }), /binding "db"/);
assert.deepEqual(
  Object.keys(infra.select({ api, db: external({ url: 'x' }), other: external({}) }, ['api'])),
  ['api', 'db'],
);

// A resource that needs containers receives them as a capability, never as an argument.
const runtime = {
  run: async () => ({
    id: 'c1',
    host: '127.0.0.1',
    ports: { 5432: 49200, 3306: 49201, 27017: 49202, 6379: 1 },
    exec: async () => ({ exitCode: 0, stdout: '' }),
    logs: async () => '',
    remove: async () => {},
  }),
  build: async () => 'built',
  listByLabel: async () => [],
  list: async () => [],
  removeAll: async () => {},
};
const url = await withSession({ db: postgres() }, async (session) => session.outputs.db?.url, {
  capabilities: { containers: runtime },
});
assert.equal(url, 'postgres://postgres:tinfra@127.0.0.1:49200/app');
await assert.rejects(
  withSession({ db: postgres() }, async () => {}),
  (error) => /capabilities\.containers/.test(String(error.cause)),
);

// The facade composes the same resources by name; a child scope can swap one and dependents follow.
assert.deepEqual(
  [facadeContainer, facadeExternal, facadeHandle, facadeRef, facadeService],
  [container, external, handle, ref, service],
);
const project = tinfra
  .use({ capability: 'containers', ...runtime })
  .bind('db', postgres())
  .bind('api', ({ db }) =>
    service({
      command: ['unused'],
      env: { URL: ref(db, 'url') },
      ready: { type: 'http', path: '/health' },
    }),
  );
const env = await project.start({ needs: ['db'] });
assert.equal(env.values.db.url, 'postgres://postgres:tinfra@127.0.0.1:49200/app');
await env[Symbol.asyncDispose]();
const staging = project.with({ db: external({ url: 'postgres://staging/app' }) });
const borrowed = await staging.start({ needs: ['db'] });
assert.equal(borrowed.values.db.url, 'postgres://staging/app');
await borrowed[Symbol.asyncDispose]();
await assert.rejects(project.start({ needs: ['missing'] }), /Unknown binding "missing"/);

// This engine runs no server. A data client connects when a test first uses it, so starting every
// database loads no driver library and reaches nothing.
const require = createRequire(import.meta.url);
const libraries = () =>
  Object.keys(require.cache).filter((file) =>
    /node_modules[\\/](pg|mysql2|mongodb|ioredis)[\\/]/.test(file),
  );
const stores = await tinfra
  .use({ capability: 'containers', ...runtime })
  .bind('db', postgres())
  .bind('other', mysql())
  .bind('documents', mongo({ database: 'app' }))
  .bind('cache', redis())
  .start({ needs: ['db', 'other', 'documents', 'cache'] });
assert.deepEqual(libraries(), []);
await assert.rejects(stores.values.cache.client.get('k'));
assert.notDeepEqual(libraries(), []);
await stores[Symbol.asyncDispose]();

// A process that runs tests elsewhere acquires once; the workers attach to the outputs it hands over.
const host = await staging.runtime.host(['db']);
assert.deepEqual(host.outputs, { db: { url: 'postgres://staging/app' } });
const attached = await project.runtime.session(['db'], { outputs: host.outputs });
assert.equal(attached.values.db.url, 'postgres://staging/app');
await attached[Symbol.asyncDispose]();
await host.close();

// The contract of a container resource is enforced on the installed package, and a resource a
// third party defines follows the same rules as the built-in ones.
assert.deepEqual(checkResourceSpec(redis.spec), []);
assert.deepEqual(checkResourceSpec(postgres.spec), []);

// A Compose file is analyzed without starting anything; unsupported keys are named, not ignored.
const stack = compose({ services: { db: { image: 'redis:7', ports: ['6379:6379'] } } });
assert.deepEqual(stack.resources.db.provider.outputs, ['host', 'port', 'port6379']);
assert.match(infra.render(stack.topology), /port6379: string/);
assert.throws(
  () => compose({ services: { web: { build: '.' } } }),
  (error) => error instanceof ComposeError && /build/.test(error.message),
);
