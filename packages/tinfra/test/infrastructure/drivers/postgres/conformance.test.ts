import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ConstraintViolation,
  runRelationalDriverConformance,
} from '../../../../src/runtime/databases';
import { postgresDriver } from '../../../../src/infrastructure/drivers/postgres';

/** Runs against a real PostgreSQL that this file starts with Docker, so it needs Docker. */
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
let client: Client | undefined;

/** -h forces TCP: the temporary server of the image's init phase only listens on a socket. */
async function ready(id: string): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      docker('exec', id, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres');
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw new Error('PostgreSQL did not become ready');
}

beforeAll(async () => {
  container = docker(
    'run',
    '-d',
    '--rm',
    '-e',
    'POSTGRES_PASSWORD=tinfra',
    '-p',
    '127.0.0.1::5432',
    'postgres:17',
  );
  await ready(container);
  const address = docker('port', container, '5432/tcp').split('\n')[0] ?? '';
  outputs['url'] = `postgres://postgres:tinfra@${address}/postgres`;
  client = new Client({ connectionString: outputs['url'] });
  await client.connect();
  await client.query(`CREATE TABLE ${items} (id integer PRIMARY KEY, note text)`);
  await client.query(`INSERT INTO ${items} VALUES (1, NULL), (2, 'x')`);
  await client.query(`CREATE TABLE ${users} (id serial PRIMARY KEY, email text NOT NULL UNIQUE)`);
  await client.query(
    `CREATE TABLE ${posts} (id serial PRIMARY KEY, user_id integer NOT NULL REFERENCES ${users}(id))`,
  );
}, 120_000);
afterAll(async () => {
  await client?.end();
  if (container) docker('rm', '-f', '-v', container);
});

describe('PostgreSQL against a real server', () => {
  const schema = {
    columns: {
      id: { type: 'number', nullable: false },
      note: { type: 'string', nullable: true },
    },
    primaryKey: ['id'],
  } as const;
  // The checks are listed when the file loads, before the server exists: they read `outputs` later.
  for (const check of runRelationalDriverConformance(postgresDriver, {
    outputs,
    table: items,
    schema,
    rows,
  }))
    it(check.name, () => check.run());

  it('returns generated values and reports a unique violation as a ConstraintViolation', async () => {
    await using connection = await postgresDriver.connect(outputs, { signal: signal() });
    const stored = await connection.insert({ table: users, values: { email: 'a@x.test' } });
    expect(stored).toMatchObject({ email: 'a@x.test' });
    expect(Reflect.get(Object(stored), 'id')).toBeTypeOf('number');
    const failure = await connection
      .insert({ table: users, values: { email: 'a@x.test' } })
      .catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(ConstraintViolation);
    expect(failure).toMatchObject({ kind: 'unique', table: users });
    expect(String(failure)).not.toContain('a@x.test');
    expect(await connection.count({ table: users, where: {} })).toBe(1);
  });

  it('reports foreign key and null violations as a portable ConstraintViolation', async () => {
    await using connection = await postgresDriver.connect(outputs, { signal: signal() });
    const fail = (table: string, values: Record<string, unknown>) =>
      connection.insert({ table, values }).catch((cause: unknown) => cause);
    const orphan = await fail(posts, { user_id: 999_999 });
    expect(orphan).toBeInstanceOf(ConstraintViolation);
    expect(orphan).toMatchObject({ kind: 'foreignKey', table: posts });
    expect(await fail(users, { email: null })).toMatchObject({ kind: 'notNull', column: 'email' });
    expect(await connection.count({ table: posts, where: {} })).toBe(0);
  });

  it('marks a serial column as defaulted in the catalog', async () => {
    await using connection = await postgresDriver.connect(outputs, { signal: signal() });
    expect((await connection.catalog())[users]?.columns['id']).toMatchObject({ default: true });
  });
});
