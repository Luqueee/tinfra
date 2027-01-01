import { execFileSync } from 'node:child_process';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { relationalClient } from '../../../../src/runtime/databases/relational/tables';
import { ConstraintViolation } from '../../../../src/runtime/databases';
import type { DatabaseSchema } from '../../../../src/runtime/databases/schema';
import { postgresSql } from '../../../../src/infrastructure/drivers/postgres/driver';

/** Table helpers and the SQL tag against a real PostgreSQL, so it needs Docker. */
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const signal = () => new AbortController().signal;
const outputs: Record<string, string> = {};
let container = '';
let schema: DatabaseSchema = {};
const hostile = [`'; DROP TABLE accounts; --`, `\\' OR 1=1 --`, '$1', '"', 'ñ 🙂'];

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
  const client = new Client({ connectionString: outputs['url'] });
  await client.connect();
  await client.query(`
    CREATE TABLE accounts (
      id serial PRIMARY KEY, email text NOT NULL UNIQUE, note text, big bigint, amount numeric(30,10),
      born date, seen timestamptz, active boolean NOT NULL DEFAULT true, avatar bytea, settings jsonb
    );
    CREATE TABLE pairs (tenant text, n int, PRIMARY KEY (tenant, n));
    CREATE TABLE events (kind text NOT NULL);
    CREATE TABLE counters (id int PRIMARY KEY, hits int NOT NULL)`);
  await client.end();
  await using connection = await postgresSql.connect(outputs, { signal: signal() });
  schema = await connection.catalog();
}, 120_000);
afterAll(() => {
  if (container) docker('rm', '-f', '-v', container);
});

const open = (abort = signal()) =>
  relationalClient(postgresSql, outputs, { schema, signal: abort });

describe('table helpers on PostgreSQL', () => {
  it('keeps bigint, numeric, dates, bytes, JSON and null exact', async () => {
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
      active: true,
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
      await db.sql.one`SELECT big, amount, seen, avatar, note FROM accounts
      WHERE amount = ${'12345678901234567890.0000000001'} AND seen = ${seen}`,
    ).toEqual({
      big: '9223372036854775807',
      amount: '12345678901234567890.0000000001',
      seen,
      avatar: Buffer.from([0, 1, 255]),
      note: null,
    });
  });

  it('keeps hostile text a value, in helpers and in the tag', async () => {
    await using db = await open();
    for (const value of hostile) {
      const stored = await db.insert('accounts', { email: value });
      expect(await db.one('accounts', { email: value })).toEqual(stored);
      expect(await db.sql.one`SELECT email FROM accounts WHERE email = ${value}`).toEqual({
        email: value,
      });
    }
    expect(await db.count('accounts')).toBeGreaterThanOrEqual(hostile.length);
  });

  it('keeps the kind of a broken constraint and writes nothing', async () => {
    await using db = await open();
    await db.insert('accounts', { email: 'once@x.test' });
    const again = db.insert('accounts', { email: 'once@x.test' });
    await expect(again).rejects.toBeInstanceOf(ConstraintViolation);
    await expect(again).rejects.toMatchObject({ kind: 'unique', table: 'accounts' });
    expect(await db.count('accounts', { email: 'once@x.test' })).toBe(1);
  });

  it('orders by the whole primary key, and tells no match from several', async () => {
    await using db = await open();
    for (const [tenant, n] of [
      ['b', 1],
      ['a', 10],
      ['a', 9],
    ] as const)
      await db.insert('pairs', { tenant, n });
    expect(await db.find('pairs')).toEqual([
      { tenant: 'a', n: 9 },
      { tenant: 'a', n: 10 },
      { tenant: 'b', n: 1 },
    ]);
    expect(await db.first('pairs')).toEqual({ tenant: 'a', n: 9 });
    expect(await db.get('pairs', { tenant: 'a', n: 10 })).toEqual({ tenant: 'a', n: 10 });
    await expect(db.one('pairs', { tenant: 'z' })).rejects.toMatchObject({ code: 'no_match' });
    await expect(db.one('pairs', { tenant: 'a' })).rejects.toMatchObject({
      code: 'multiple_matches',
    });
    await db.insert('events', { kind: 'sent' });
    expect(await db.one('events', { kind: 'sent' })).toEqual({ kind: 'sent' });
  });
});

describe('statements on PostgreSQL', () => {
  it('runs one statement: several are refused even without values, and writes give no rows', async () => {
    await using db = await open();
    await expect(db.sql`DELETE FROM events; SELECT 1`).rejects.toThrow('multiple commands');
    expect(await db.sql`UPDATE events SET kind = kind`).toEqual([]);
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

  it('cancels a statement in flight and closes the connection', async () => {
    const controller = new AbortController();
    await using db = await open(controller.signal);
    const sleeping = db.sql`SELECT pg_sleep(30)`;
    setTimeout(() => controller.abort(new Error('the test timed out')), 200);
    await expect(sleeping).rejects.toThrow('the test timed out');
    await expect(db.count('events')).rejects.toThrow('the test timed out');
  }, 15_000);

  it('reports a schema that no longer fits the database', async () => {
    await using db = await open();
    await db.sql`CREATE TABLE drifting (id int PRIMARY KEY, label text)`;
    await db.sql`INSERT INTO drifting VALUES (1, 'secret')`;
    const stale = await relationalClient(postgresSql, outputs, {
      schema: {
        drifting: {
          columns: {
            id: { type: 'number', nullable: false },
            label: { type: 'number', nullable: false },
          },
          primaryKey: ['id'],
        },
      },
      signal: signal(),
    });
    await using _ = stale;
    await expect(stale.get('drifting', 1)).rejects.toThrow('probably stale');
  });
});
