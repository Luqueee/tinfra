import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { introspectProject } from 'tinfra/project';
import {
  NestletCapabilityError,
  microsandbox,
  nestlet,
  runWorkspaceRuntimeConformance,
  sshDocker,
  workspaces,
} from '@tinfra/workspaces';
import { dragonfly, mysql, redis, valkey } from 'tinfra/resources';
import { ConstraintViolation, isRow } from 'tinfra/protocols';
import {
  drivers,
  defineKeyValueDriver,
  defineRelationalDriver,
  conformance,
} from 'tinfra/adapters';

for (const value of [
  drivers.postgresIsolation,
  drivers.mysqlIsolation,
  defineKeyValueDriver,
  defineRelationalDriver,
  isRow,
  drivers.keyValueClient,
  drivers.keyValueSource,
  drivers.relationalClient,
  drivers.relationalIsolation,
  drivers.relationalSchemaSource,
  conformance.keyValue,
  conformance.relational,
])
  assert.equal(typeof value, 'function');
assert.equal(typeof drivers.postgres.connect, 'function');
assert.equal(typeof drivers.mysql.connect, 'function');
assert.equal(typeof mysql, 'function');
assert.throws(() => mysql({ migrate: ['./migrate'], migrateOn: 'start' }), /migrateOn/);
const persistent = mysql({
  container: { mounts: [{ type: 'bind', source: '/data', target: '/var/lib/mysql' }] },
  migrate: { command: ['./migrate'], history: 'migrator' },
});
assert.notEqual(persistent.data, 'new');
assert.equal(persistent.migrate.history, 'migrator');
assert.equal(typeof drivers.redis.connect, 'function');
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
const declare = workspaces(workspaceRuntime);
assert.throws(() => declare('spec', { timeoutMs: 1200 }), /startupTimeoutMs/);
const workspace = declare('spec', { readyPath: '/health', startupTimeoutMs: 1200 });
assert.equal(workspace.startupTimeoutMs, 1200);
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
  set: async (c, key, value, { ttlMs }) => {
    databases[c.database].set(key, { value, ttl: ttlMs ?? -1 });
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
  await using client = await drivers.keyValueClient(keyValueDriver, {});
  await using other = await client.database(1);
  await client.set('a:1', 'x', { ttlMs: 30_000 });
  await other.set('a:2', 'y');
  assert.deepEqual(await client.keys('a:*'), ['a:1']);
  assert.deepEqual(await other.keys('a:*', { limit: 1 }), ['a:2']);
  await other.set('a:3', 'z');
  await assert.rejects(other.keys('a:*', { limit: 1 }), { code: 'keys_truncated' });
  assert.equal((await other.keys('a:*', { limit: 1, partial: true })).length, 1);
  assert.equal(await client.ttl('a:1'), 30_000);
  assert.equal(await other.ttl('a:2'), null);
  assert.equal(await client.ttl('missing'), undefined);
  await assert.rejects(client.database(2), /out of range/);
  await assert.rejects(client.keys('a:*', { limit: 0 }), /limit/);
}

// A clean project whose configuration imports the schema it has not generated yet.
const cwd = join(process.cwd(), `introspect-${process.versions.bun ? 'bun' : 'node'}`);
await rm(cwd, { recursive: true, force: true });
await mkdir(cwd, { recursive: true });
await writeFile(
  join(cwd, 'tinfra.config.ts'),
  `import { readFile } from 'node:fs/promises';
import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';
import { schema } from './generated/db/schema';
const catalog = new URL('file://${join(cwd, 'catalog.json')}');
const introspect = async () => JSON.parse(await readFile(catalog, 'utf8'));
const db = { ...external({ url: 'fake://db' }), schema: { introspect }, tables: Object.keys(schema) };
export default Object.assign(tinfra.bind('db', db), { output: 'generated' });
`,
);
const describeUsers = (type = 'number') =>
  writeFile(
    join(cwd, 'catalog.json'),
    JSON.stringify({ users: { columns: { id: { type, nullable: false } }, primaryKey: ['id'] } }),
  );
const introspect = (check = false) => introspectProject({ cwd, name: 'db', check });

await describeUsers('number');
await assert.rejects(introspect(true), /the file does not exist/);
const path = await introspect(false);
assert.equal(path, join(cwd, 'generated', 'db', 'schema.ts'));
const generated = await readFile(path, 'utf8');
await introspect(true);
await describeUsers('string');
await assert.rejects(introspect(true), /users\.id: type number -> string/);
assert.equal(await readFile(path, 'utf8'), generated);
