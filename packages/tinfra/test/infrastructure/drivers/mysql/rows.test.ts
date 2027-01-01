import { execFileSync } from 'node:child_process';
import { createConnection } from 'mysql2/promise';
import type { Connection } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { relationalClient } from '../../../../src/runtime/databases/relational/tables';
import type { DatabaseSchema } from '../../../../src/runtime/databases/schema';
import { mysqlSql } from '../../../../src/infrastructure/drivers/mysql/driver';

/** Table helpers and the SQL tag against a real MySQL, so it needs Docker. */
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const signal = () => new AbortController().signal;
const outputs: Record<string, string> = {};
let container = '';
let schema: DatabaseSchema = {};
const hostile = [`'; DROP TABLE accounts; --`, `\\' OR 1=1 --`, '?', '`', 'ñ 🙂'];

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
  const client = await ready(outputs['url']);
  for (const statement of [
    `CREATE TABLE accounts (
      id int AUTO_INCREMENT PRIMARY KEY, email varchar(100) NOT NULL UNIQUE, note text, big bigint,
      amount decimal(30,10), born date, seen datetime(3), avatar varbinary(8), settings json
    )`,
    `CREATE TABLE pairs (tenant varchar(8) DEFAULT 'x', n int AUTO_INCREMENT, PRIMARY KEY (tenant, n), KEY (n))`,
    `CREATE TABLE tokens (id char(36) DEFAULT (uuid()) PRIMARY KEY, label text)`,
    `CREATE TABLE events (kind varchar(8) NOT NULL)`,
    `CREATE TABLE routes (tenant varchar(8), n int, PRIMARY KEY (tenant, n))`,
    `CREATE TABLE counters (id int PRIMARY KEY, hits int NOT NULL)`,
  ])
    await client.query(statement);
  await client.end();
  await using connection = await mysqlSql.connect(outputs, { signal: signal() });
  schema = await connection.catalog();
}, 120_000);
afterAll(() => {
  if (container) docker('rm', '-f', '-v', container);
});

const open = (abort = signal()) => relationalClient(mysqlSql, outputs, { schema, signal: abort });

describe('table helpers on MySQL', () => {
  it('recovers the inserted row without RETURNING and keeps values exact', async () => {
    await using db = await open();
    const seen = new Date('2024-02-29T23:59:59.123Z');
    const stored = await db.insert('accounts', {
      email: 'exact@x.test',
      note: null,
      big: '9223372036854775807',
      amount: '12345678901234567890.0000000001',
      seen,
      avatar: new Uint8Array([0, 1, 255]),
      settings: { list: [1, null] },
    });
    expect(stored).toMatchObject({
      note: null,
      born: null,
      big: '9223372036854775807',
      amount: '12345678901234567890.0000000001',
      seen,
      settings: { list: [1, null] },
    });
    expect(await db.get('accounts', stored['id'])).toEqual(stored);
    expect(await db.one('accounts', { big: '9223372036854775807', note: null, seen })).toEqual(
      stored,
    );
    expect(
      await db.sql`SELECT big, amount, seen FROM accounts WHERE seen = ${seen}
      ORDER BY id LIMIT ${1}`,
    ).toEqual([{ big: '9223372036854775807', amount: '12345678901234567890.0000000001', seen }]);
    // Zero asks MySQL for the next number, not for the row zero.
    const next = await db.insert('accounts', { id: 0, email: 'zero@x.test' });
    expect(next['email']).toBe('zero@x.test');
    expect(next['id']).not.toBe(0);
  });

  it('keeps hostile text a value, whatever the SQL mode says about quotes', async () => {
    await using db = await open();
    for (const mode of ['', 'NO_BACKSLASH_ESCAPES']) {
      await db.sql`SET SESSION sql_mode = ${mode}`;
      for (const value of hostile) {
        const email = `${mode}${value}`;
        const stored = await db.insert('accounts', { email });
        expect(stored['email']).toBe(email);
        expect(await db.one('accounts', { email })).toEqual(stored);
        expect(await db.sql.one`SELECT email FROM accounts WHERE email = ${email}`).toEqual({
          email,
        });
      }
    }
    expect(await db.count('accounts', { email: hostile[0] })).toBe(1);
  });

  it('reads back a composite key only when it knows every column of it', async () => {
    await using db = await open();
    const stored = await db.insert('pairs', { tenant: 'a' });
    expect(stored).toEqual({ tenant: 'a', n: 1 });
    // The default of `tenant` cannot be known, nor a generated UUID: nothing is written.
    await expect(db.insert('pairs', { n: 7 })).rejects.toThrow('its key column tenant');
    await expect(db.insert('tokens', { label: 'x' })).rejects.toThrow('its key column id');
    await expect(db.insert('events', { kind: 'sent' })).rejects.toThrow('has no primary key');
    expect(await db.count('pairs')).toBe(1);
    expect(await db.count('tokens')).toBe(0);
    expect(await db.count('events')).toBe(0);
  });

  it('runs one statement and gives no rows for a write', async () => {
    await using db = await open();
    await expect(db.sql`SELECT 1; SELECT 2`).rejects.toThrow();
    expect(await db.sql`DELETE FROM events`).toEqual([]);
  });

  it('cancels a statement in flight without waiting for it', async () => {
    const controller = new AbortController();
    const db = await open(controller.signal);
    const sleeping = db.sql`SELECT SLEEP(30)`;
    setTimeout(() => controller.abort(new Error('the test timed out')), 200);
    await expect(sleeping).rejects.toThrow('the test timed out');
    await db[Symbol.asyncDispose]();
  }, 15_000);
});

describe('keys and statements on MySQL', () => {
  it('finds rows of a composite key in the order of the whole key', async () => {
    await using db = await open();
    for (const [tenant, n] of [
      ['b', 1],
      ['a', 10],
      ['a', 9],
    ] as const)
      await db.insert('routes', { tenant, n });
    expect(await db.find('routes')).toEqual([
      { tenant: 'a', n: 9 },
      { tenant: 'a', n: 10 },
      { tenant: 'b', n: 1 },
    ]);
    expect(await db.first('routes')).toEqual({ tenant: 'a', n: 9 });
    expect(await db.get('routes', { tenant: 'a', n: 10 })).toEqual({ tenant: 'a', n: 10 });
  });

  it('gives the returned rows, never the number of affected ones', async () => {
    await using db = await open();
    await db.sql`INSERT INTO counters VALUES (1, 0), (2, 0)`;
    expect(await db.sql`UPDATE counters SET hits = hits + 1`).toEqual([]);
    expect(await db.count('counters', { hits: 1 })).toBe(2);
    await expect(db.sql.one`UPDATE counters SET hits = 2 WHERE id = ${1}`).rejects.toMatchObject({
      code: 'no_match',
    });
    expect(await db.count('counters', { hits: 2 })).toBe(1);
    expect(await db.sql`DELETE FROM counters`).toEqual([]);
    expect(await db.count('counters')).toBe(0);
  });
});
