import assert from 'node:assert/strict';
import {
  NestletCapabilityError,
  microsandbox,
  nestlet,
  runWorkspaceRuntimeConformance,
  sshDocker,
  workspaces,
} from '@tinfra/workspaces';
import { dragonfly, mysql, redis, valkey } from 'tinfra';
import {
  mysqlDriver,
  mysqlIsolation,
  postgresDriver,
  postgresIsolation,
  redisDriver,
} from 'tinfra';
import {
  ConstraintViolation,
  defineKeyValueDriver,
  defineRelationalDriver,
  isRow,
  keyValueClient,
  keyValueSource,
  relationalClient,
  relationalIsolation,
  relationalSchemaSource,
  runKeyValueDriverConformance,
  runRelationalDriverConformance,
} from 'tinfra';

for (const value of [
  postgresIsolation,
  mysqlIsolation,
  defineKeyValueDriver,
  defineRelationalDriver,
  isRow,
  keyValueClient,
  keyValueSource,
  relationalClient,
  relationalIsolation,
  relationalSchemaSource,
  runKeyValueDriverConformance,
  runRelationalDriverConformance,
])
  assert.equal(typeof value, 'function');
assert.equal(typeof postgresDriver.connect, 'function');
assert.equal(typeof mysqlDriver.connect, 'function');
assert.equal(typeof mysql, 'function');
assert.equal(typeof redisDriver.connect, 'function');
for (const resource of [redis, valkey, dragonfly]) assert.equal(typeof resource, 'function');

const violation = new ConstraintViolation('unique', 'users', 'email', new Error('native'));
assert.equal(violation.code, 'constraint_violation');
assert.equal(violation.kind, 'unique');
assert.match(violation.message, /users/);

const workspaceRuntime = {
  kind: 'fake',
  connect: async () => ({
    acquire: async () => ({
      failed: new Promise(() => {}),
      ready: async () => ({ host: '127.0.0.1', port: 4000 }),
      release: async () => {},
    }),
    close: async () => {},
  }),
};
const workspace = workspaces(workspaceRuntime)('spec', { readyPath: '/health' });
assert.equal(workspace.kind, 'workspace:fake');
assert.deepEqual(workspace.provider.outputs, ['url']);
assert.equal(workspace.config.readyPath, '/health');
assert.equal(runWorkspaceRuntimeConformance(workspaceRuntime, { spec: 'spec' }).length, 4);
// The optional client is loaded only when a workspace starts.
assert.equal(nestlet({ socketPath: '/run/nestlet.sock' }).kind, 'nestlet');
assert.equal(new NestletCapabilityError('nat').capability, 'nat');
assert.equal(sshDocker('lab').kind, 'ssh-docker');
assert.equal(microsandbox().kind, 'microsandbox');
assert.throws(() => sshDocker('-oProxyCommand=x'), /Invalid SSH host/);

// The client lists keys, reads lifetimes and selects logical databases through any driver.
/** @type {Map<string, { value: string; ttl: number }>[]} */
const databases = [
  new Map(/** @type {[string, { value: string; ttl: number }][]} */ ([])),
  new Map(/** @type {[string, { value: string; ttl: number }][]} */ ([])),
];
const keyValueDriver = defineKeyValueDriver({
  name: 'consumer',
  connect: async () => ({ database: 0 }),
  close: async () => {},
  get: async (c, key) => databases[c.database].get(key)?.value,
  set: async (c, key, value, { ttlSeconds }) => {
    databases[c.database].set(key, { value, ttl: ttlSeconds ?? -1 });
  },
  delete: async (c, key) => databases[c.database].delete(key),
  exists: async (c, key) => databases[c.database].has(key),
  scan: async (c, pattern, limit) =>
    [...databases[c.database].keys()]
      .filter((key) => key.startsWith(pattern.replace('*', '')))
      .slice(0, limit),
  ttl: async (c, key) => databases[c.database].get(key)?.ttl ?? -2,
  select: async (c, database) => {
    if (!databases[database]) throw new Error('ERR DB index is out of range');
    c.database = database;
  },
});
{
  await using client = await keyValueClient(keyValueDriver, {});
  await using other = await client.database(1);
  await client.set('a:1', 'x', { ttlSeconds: 30 });
  await other.set('a:2', 'y');
  assert.deepEqual(await client.keys('a:*'), ['a:1']);
  assert.deepEqual(await other.keys('a:*', { limit: 1 }), ['a:2']);
  await other.set('a:3', 'z');
  await assert.rejects(other.keys('a:*', { limit: 1 }), { code: 'keys_truncated' });
  assert.equal((await other.keys('a:*', { limit: 1, partial: true })).length, 1);
  assert.equal(await client.ttl('a:1'), 30);
  assert.equal(await other.ttl('a:2'), null);
  assert.equal(await client.ttl('missing'), undefined);
  await assert.rejects(client.database(2), /out of range/);
  await assert.rejects(client.keys('a:*', { limit: 0 }), /limit/);
}
