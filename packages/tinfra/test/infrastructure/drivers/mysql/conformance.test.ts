import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createConnection } from 'mysql2/promise';
import type { Connection, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ConstraintViolation,
  runMigration,
  runRelationalDriverConformance,
} from '../../../../src/runtime/databases';
import { mysqlDriver, mysqlIsolation } from '../../../../src/infrastructure/drivers/mysql';

/** Runs against a real MySQL that this file starts with Docker, so it needs Docker. */
const suffix = randomUUID().replaceAll('-', '').slice(0, 8);
const items = `tinfra_conf_items_${suffix}`;
const users = `tinfra_conf_users_${suffix}`;
const posts = `tinfra_conf_posts_${suffix}`;
const outputs: Record<string, string> = {};
const signal = () => new AbortController().signal;
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const rows = [
  { id: 1, note: null },
  { id: 2, note: 'x' },
];
let container = '';
let client: Connection | undefined;
const databases = async () =>
  ((await client?.query<RowDataPacket[]>('SHOW DATABASES'))?.[0] ?? []).map((row) =>
    String(row['Database']),
  );

async function ready(url: string): Promise<Connection> {
  let last: unknown;
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      return await createConnection({ uri: url, allowPublicKeyRetrieval: true });
    } catch (cause) {
      last = cause;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw new Error('MySQL did not become ready', { cause: last });
}

beforeAll(async () => {
  container = docker(
    'run',
    '-d',
    '--rm',
    '-e',
    'MYSQL_ROOT_PASSWORD=tinfra',
    '-e',
    'MYSQL_DATABASE=app',
    '-p',
    '127.0.0.1::3306',
    'mysql:8.4',
  );
  const address = docker('port', container, '3306/tcp').split('\n')[0] ?? '';
  outputs['url'] = `mysql://root:tinfra@${address}/app`;
  client = await ready(outputs['url']);
  await client.query(`CREATE TABLE ${items} (id int PRIMARY KEY, note text)`);
  await client.query(`INSERT INTO ${items} VALUES (1, NULL), (2, 'x')`);
  await client.query(
    `CREATE TABLE ${users} (id int AUTO_INCREMENT PRIMARY KEY, email varchar(100) NOT NULL UNIQUE, tags json, big bigint NOT NULL DEFAULT 1)`,
  );
  await client.query(
    `CREATE TABLE ${posts} (id int AUTO_INCREMENT PRIMARY KEY, user_id int NOT NULL, FOREIGN KEY (user_id) REFERENCES ${users}(id))`,
  );
}, 180_000);
afterAll(async () => {
  await client?.end();
  if (container) docker('rm', '-f', '-v', container);
});

describe('MySQL against a real server', () => {
  const schema = {
    columns: {
      id: { type: 'number', nullable: false },
      note: { type: 'string', nullable: true },
    },
    primaryKey: ['id'],
  } as const;
  // The checks are listed when the file loads, before the server exists: they read `outputs` later.
  for (const check of runRelationalDriverConformance(mysqlDriver, {
    outputs,
    table: items,
    schema,
    rows,
  }))
    it(check.name, () => check.run());

  it('returns the generated key and JSON on insert, and reads bigint as a string', async () => {
    await using connection = await mysqlDriver.connect(outputs, { signal: signal() });
    const stored = await connection.insert({
      table: users,
      values: { email: 'a@x.test', tags: ['a', 'b'] },
    });
    expect(stored).toMatchObject({
      email: 'a@x.test',
      tags: ['a', 'b'],
      big: '1',
    });
    expect(Reflect.get(Object(stored), 'id')).toBeTypeOf('number');
    expect(await connection.count({ table: users, where: {} })).toBe(1);
  });

  it('reports unique, foreign key and null violations as a portable ConstraintViolation', async () => {
    await using connection = await mysqlDriver.connect(outputs, { signal: signal() });
    const fail = (table: string, values: Record<string, unknown>) =>
      connection.insert({ table, values }).catch((cause: unknown) => cause);
    const unique = await fail(users, { email: 'a@x.test' });
    expect(unique).toBeInstanceOf(ConstraintViolation);
    expect(unique).toMatchObject({ kind: 'unique', table: users });
    expect(String(unique)).not.toContain('a@x.test');
    expect(await fail(posts, { user_id: 999_999 })).toMatchObject({ kind: 'foreignKey' });
    expect(await fail(users, { email: null })).toMatchObject({ kind: 'notNull', column: 'email' });
  });

  it('marks AUTO_INCREMENT and constant defaults in the catalog', async () => {
    await using connection = await mysqlDriver.connect(outputs, { signal: signal() });
    const columns = (await connection.catalog())[users]?.columns;
    expect(columns?.['id']).toMatchObject({ default: true });
    expect(columns?.['big']).toMatchObject({ type: 'string', default: true });
    expect(columns?.['tags']).toMatchObject({ type: 'json', nullable: true });
  });

  it('isolates: copies tables, rows and foreign keys per fork and drops what it created', async () => {
    const migrate = [
      process.execPath,
      '-e',
      `const { createConnection } = require('mysql2/promise');
       (async () => {
         const c = await createConnection({ uri: process.env.DATABASE_URL });
         await c.query('CREATE TABLE parent (id int AUTO_INCREMENT PRIMARY KEY, name varchar(20) NOT NULL)');
         await c.query('CREATE TABLE child (id int AUTO_INCREMENT PRIMARY KEY, parent_id int NOT NULL, doubled int AS (parent_id * 2) VIRTUAL, FOREIGN KEY (parent_id) REFERENCES parent(id))');
         await c.query("INSERT INTO parent (name) VALUES ('seed')");
         await c.end();
       })();`,
    ];
    const isolation = mysqlIsolation();
    const context = { session: randomUUID(), signal: signal() };
    const prepared = await isolation.prepare(outputs, context);
    const template = isolation.templateUrl?.(prepared.outputs) ?? '';
    await runMigration(migrate, template, { signal: signal(), cleanupTimeoutMs: 5000 });
    const fork = await isolation.fork(prepared.outputs, { scope: 'test', signal: signal() });
    const other = await isolation.fork(prepared.outputs, { scope: 'test', signal: signal() });
    expect(fork.outputs['url']).not.toBe(other.outputs['url']);
    await using connection = await mysqlDriver.connect(fork.outputs, { signal: signal() });
    expect(await connection.count({ table: 'parent', where: {} })).toBe(1);
    const orphan = await connection
      .insert({ table: 'child', values: { parent_id: 999 } })
      .catch((cause: unknown) => cause);
    expect(orphan).toMatchObject({ kind: 'foreignKey' });
    await connection.insert({ table: 'child', values: { parent_id: 1 } });
    await using untouched = await mysqlDriver.connect(other.outputs, { signal: signal() });
    expect(await untouched.count({ table: 'child', where: {} })).toBe(0);
    expect(
      (await databases()).filter((name) => name.startsWith('tinfra_')).length,
    ).toBeGreaterThanOrEqual(3);
    await fork.release({ signal: signal() });
    await other.release({ signal: signal() });
    await prepared.release({ signal: signal() });
    expect(await databases()).not.toContainEqual(expect.stringMatching(/^tinfra_[0-9a-f]{16}_/));
  }, 120_000);
});
