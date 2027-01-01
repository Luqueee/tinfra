import { describe, expect, it } from 'vitest';
import { TinfraError } from 'tinfra';
import { relationalClient } from '../../../../src/runtime/databases/relational/tables';
import { memoryDriver } from './memory-driver';
import { misuse } from '../support';

const schema = {
  users: {
    columns: {
      id: { type: 'number', nullable: false, default: true },
      email: { type: 'string', nullable: false },
      bio: { type: 'string', nullable: true },
      seen: { type: 'date', nullable: true },
      settings: { type: 'json', nullable: true },
      slug: { type: 'string', nullable: true, generated: true },
    },
    primaryKey: ['id'],
  },
  pairs: {
    columns: {
      tenant: { type: 'string', nullable: false },
      n: { type: 'number', nullable: false },
    },
    primaryKey: ['tenant', 'n'],
  },
  events: { columns: { kind: { type: 'string', nullable: false } }, primaryKey: [] },
} as const;

const user = (id: number, email: string) => ({
  id,
  email,
  bio: null,
  seen: null,
  settings: null,
  slug: null,
});

const data = () => ({
  users: [user(2, 'b@x.test'), user(1, 'a@x.test')],
  pairs: [
    { tenant: 'b', n: 1 },
    { tenant: 'a', n: 10 },
    { tenant: 'a', n: 9 },
  ],
  events: [{ kind: 'sent' }, { kind: 'sent' }],
});

const open = async (
  signal = new AbortController().signal,
  tables: Parameters<typeof memoryDriver>[1] = data(),
) => {
  const memory = memoryDriver(schema, tables, { users: { bio: null, seen: null, slug: null } });
  const db = await relationalClient(memory.driver, {}, { schema, signal });
  return { ...memory, db };
};

describe('table helpers', () => {
  it('gets, finds and counts by scalar and composite keys in ascending key order', async () => {
    const { db } = await open();
    await using _ = db;
    expect(await db.get('users', 2)).toEqual(user(2, 'b@x.test'));
    expect(await db.get('users', 3)).toBeUndefined();
    expect(await db.get('pairs', { n: 9, tenant: 'a' })).toEqual({ tenant: 'a', n: 9 });
    expect(await db.first('pairs')).toEqual({ tenant: 'a', n: 9 });
    expect(await db.first('pairs', { tenant: 'b' })).toEqual({ tenant: 'b', n: 1 });
    expect(await db.first('pairs', { tenant: 'z' })).toBeUndefined();
    expect((await db.find('pairs')).map(({ n }) => n)).toEqual([9, 10, 1]);
    expect(await db.count('pairs', { tenant: 'a' })).toBe(2);
    expect(await db.one('users', { email: 'a@x.test' })).toEqual(user(1, 'a@x.test'));
  });

  it('tells absence from multiplicity in one, after asking for two rows', async () => {
    const { db, log } = await open();
    await using _ = db;
    const none = db.one('users', { email: 'secret@x.test' });
    await expect(none).rejects.toMatchObject({ code: 'no_match' });
    expect(await none.catch((error: unknown) => TinfraError.is(error))).toBe(true);
    await expect(none).rejects.toThrow('No row of users matches the filter on email');
    await expect(none).rejects.not.toThrow('secret');
    const many = db.one('events', { kind: 'sent' });
    await expect(many).rejects.toMatchObject({ code: 'multiple_matches' });
    await expect(many).rejects.toThrow('More than one row of events matches');
    expect(log.statements.at(-1)).toMatchObject({ limit: 2 });
  });

  it('keeps one, find and count on a table without a key, and refuses get and first', async () => {
    const { db, log } = await open();
    await using _ = db;
    expect(await db.count('events')).toBe(2);
    expect(await db.find('events')).toHaveLength(2);
    await expect(misuse(db, 'get', 'events', 'sent')).rejects.toThrow('no primary key');
    await expect(misuse(db, 'first', 'events')).rejects.toThrow('no primary key');
    expect(log.statements).toHaveLength(2);
  });

  it.each([
    ['find', 'ghosts'],
    ['find', 'toString'],
    ['find', 'users', { nope: 1 }],
    ['find', 'users', { id: '1' }],
    ['find', 'users', { id: Number.NaN }],
    ['find', 'users', { email: { $ne: '' } }],
    ['find', 'users', { email: null }],
    ['find', 'users', { email: undefined }],
    ['find', 'users', { settings: 'x' }],
    ['count', 'users', new Map([['email', 'a@x.test']])],
    ['count', 'users', []],
    ['get', 'users', { id: 1 }],
    ['get', 'users', null],
    ['get', 'users', '1'],
    ['get', 'pairs', 'a'],
    ['get', 'pairs', { tenant: 'a' }],
    ['get', 'pairs', { tenant: 'a', n: 1, extra: 1 }],
    ['get', 'pairs', { tenant: 'a', n: undefined }],
    ['insert', 'users', { email: 'x', slug: 'x' }],
    ['insert', 'users', { email: { toString: 1 } }],
    ['insert', 'users', { email: 'x', seen: new Date('no') }],
    ['insert', 'users', new Map()],
  ])('refuses %s %s %o before it sends anything', async (operation, ...args) => {
    const { db, log } = await open();
    await using _ = db;
    await expect(misuse(db, operation, ...args)).rejects.toThrow();
    expect(log.statements).toEqual([]);
  });

  it('inserts with the database defaults and returns the stored row', async () => {
    const { db } = await open();
    await using _ = db;
    expect(await db.insert('users', { email: 'c@x.test', id: 3, settings: { a: 1 } })).toEqual({
      ...user(3, 'c@x.test'),
      settings: { a: 1 },
    });
  });
});

describe('table clients', () => {
  it('reports rows that no longer fit the schema without their values', async () => {
    const stale = await open(undefined, {
      users: [{ ...user(1, 'a@x.test'), email: 7_654_321 }],
    });
    await using _ = stale.db;
    for (const read of [stale.db.get('users', 1), stale.db.one('users'), stale.db.find('users')]) {
      await expect(read).rejects.toThrow('probably stale; run tinfra introspect');
      await expect(read).rejects.not.toThrow('7654321');
    }
  });

  it('has no sql member when the driver does not advertise it', async () => {
    const { db } = await open();
    await using _ = db;
    expect('sql' in db).toBe(false);
  });

  it('closes its connection once and refuses to be used afterwards', async () => {
    const { db, log } = await open();
    await db[Symbol.asyncDispose]();
    await db[Symbol.asyncDispose]();
    expect(log.closes).toBe(1);
    await expect(db.count('users')).rejects.toThrow('The database client is closed');
    expect(log.statements).toEqual([]);
  });

  it('closes the connection when cancelled, and keeps the reason', async () => {
    const controller = new AbortController();
    const { db, log } = await open(controller.signal);
    controller.abort(new Error('the test timed out'));
    await expect(db.count('users')).rejects.toThrow('the test timed out');
    await expect.poll(() => log.closes).toBe(1);
    await db[Symbol.asyncDispose]();
    expect(log.closes).toBe(1);
    const late = memoryDriver(schema, data());
    await expect(
      relationalClient(late.driver, {}, { schema, signal: controller.signal }),
    ).rejects.toThrow('the test timed out');
    expect(late.log.connects).toBe(0);
  });
});

describe('table requests', () => {
  it('filters a nullable column by null', async () => {
    const { db, log } = await open();
    await using _ = db;
    expect(await db.count('users', { bio: null })).toBe(2);
    expect(log.statements.at(-1)).toMatchObject({ where: { bio: null } });
  });

  it('leaves an undefined value out of an insert', async () => {
    const { db, log } = await open();
    await using _ = db;
    await misuse(db, 'insert', 'users', { email: 'c@x.test', id: 3, settings: {}, bio: undefined });
    expect(log.statements.at(-1)).toStrictEqual({
      table: 'users',
      values: { email: 'c@x.test', id: 3, settings: {} },
    });
  });

  it('fails to open with the message of the driver', async () => {
    const { driver, log } = memoryDriver(schema, data());
    log.failWith = new Error('connection failed');
    await expect(
      relationalClient(driver, {}, { schema, signal: new AbortController().signal }),
    ).rejects.toThrow('connection failed');
  });
});
