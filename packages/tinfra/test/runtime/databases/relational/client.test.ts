import { expect, it } from 'vitest';
import { drivers } from '../../../../src/runtime';
import type { DatabaseSchema } from '../../../../src/protocols';
import { memoryDriver } from './memory-driver';

const schema = {
  users: {
    columns: {
      id: { type: 'number', nullable: false },
      bio: { type: 'string', nullable: true },
      data: { type: 'json', nullable: false },
    },
    primaryKey: ['id'],
  },
  pairs: {
    columns: { a: { type: 'number', nullable: false }, b: { type: 'string', nullable: false } },
    primaryKey: ['a', 'b'],
  },
  unkeyed: { columns: { id: { type: 'number', nullable: false } }, primaryKey: [] },
} as const satisfies DatabaseSchema;

const rows = {
  users: [
    { id: 2, bio: null, data: {} },
    { id: 1, bio: 'hi', data: {} },
    { id: 3, bio: null, data: {} },
  ],
  pairs: [{ a: 1, b: 'x' }],
  unkeyed: [{ id: 1 }],
};
const broad: DatabaseSchema = schema;

it('reads by key, by filter and by count, with the statements the driver should see', async () => {
  const { driver, log } = memoryDriver(schema, rows);
  const client = await drivers.relationalClient(driver, {}, schema);
  expect(await client.get('users', 1)).toEqual(rows.users[1]);
  expect(await client.get('users', 9)).toBeUndefined();
  expect(await client.get('pairs', { a: 1, b: 'x' })).toEqual(rows.pairs[0]);
  expect(log.statements.at(0)).toEqual({ table: 'users', where: { id: 1 }, orderBy: [], limit: 1 });
  expect(
    await (
      await drivers.relationalClient(driver, {}, broad)
    ).find('users', { bio: null, id: undefined }),
  ).toEqual([rows.users[0], rows.users[2]]);
  expect(log.statements.at(-1)).toEqual({ table: 'users', where: { bio: null }, orderBy: ['id'] });
  expect(await client.count('users', { bio: null })).toBe(2);
  expect(await client.count('users')).toBe(3);
  await client[Symbol.asyncDispose]();
});

it('inserts, returns the stored row and refuses unknown or generated columns first', async () => {
  const table = {
    columns: {
      id: { type: 'number', nullable: false, default: true },
      slug: { type: 'string', nullable: false, generated: true },
      name: { type: 'string', nullable: false },
    },
    primaryKey: ['id'],
  } as const;
  const items = { items: table } as const satisfies DatabaseSchema;
  const { driver, log } = memoryDriver(items, {}, { items: { id: 7, slug: 'x' } });
  const client = await drivers.relationalClient(driver, {}, items);
  expect(await client.insert('items', { name: 'a' })).toEqual({ id: 7, slug: 'x', name: 'a' });
  expect(log.statements.at(-1)).toEqual({ table: 'items', values: { name: 'a' } });
  const widened: DatabaseSchema = items;
  const unsafe = await drivers.relationalClient(driver, {}, widened);
  const before = log.statements.length;
  await expect(unsafe.insert('items', { slug: 'y' })).rejects.toThrow(
    'Invalid insert column: slug',
  );
  await expect(unsafe.insert('items', { nope: 1 })).rejects.toThrow('Invalid insert column: nope');
  await expect(unsafe.insert('missing', {})).rejects.toThrow('Unknown table: missing');
  expect(log.statements).toHaveLength(before);
  await unsafe.insert('items', { name: 'z', id: undefined });
  expect(log.statements.at(-1)).toEqual({ table: 'items', values: { name: 'z' } });
  await client[Symbol.asyncDispose]();
  await unsafe[Symbol.asyncDispose]();
});

it('refuses invalid requests before the driver sees a statement', async () => {
  const { driver, log } = memoryDriver(schema, rows);
  const client = await drivers.relationalClient(driver, {}, broad);
  await expect(client.find('missing')).rejects.toThrow('Unknown table: missing');
  await expect(client.find('users', { data: {} })).rejects.toThrow('Invalid filter column: data');
  await expect(client.find('users', { nope: 1 })).rejects.toThrow('Invalid filter column: nope');
  await expect(client.get('pairs', { a: 1 })).rejects.toThrow('Missing primary key column b');
  await expect(client.get('unkeyed', {})).rejects.toThrow('Table unkeyed has no primary key');
  expect(log.statements).toEqual([]);
  await client[Symbol.asyncDispose]();
});

it('reports a stale schema without leaking row values', async () => {
  const { driver } = memoryDriver(schema, { users: [{ id: 'secret', bio: null, data: {} }] });
  const client = await drivers.relationalClient(driver, {}, schema);
  const failure = client.find('users');
  await expect(failure).rejects.toThrow(
    'generated schema is probably stale; run tinfra introspect',
  );
  await expect(failure).rejects.not.toThrow('secret');
  await client[Symbol.asyncDispose]();
});

it('closes its connection once, and surfaces a failed connection with the driver message', async () => {
  const { driver, log } = memoryDriver(schema, rows);
  const client = await drivers.relationalClient(driver, {}, schema);
  await client[Symbol.asyncDispose]();
  await client[Symbol.asyncDispose]();
  expect(log).toMatchObject({ connects: 1, closes: 1 });
  log.failWith = new Error('connection failed');
  await expect(drivers.relationalClient(driver, {}, schema)).rejects.toThrow('connection failed');
});

it('introspects through the driver, closes the connection and honors cancellation', async () => {
  const { driver, log } = memoryDriver(schema, rows);
  const source = drivers.relationalSchemaSource(driver, { migrate: ['migrate'] });
  expect(source.migrate).toEqual(['migrate']);
  expect(await source.introspect({}, { signal: new AbortController().signal })).toEqual(schema);
  expect(log).toMatchObject({ connects: 1, closes: 1 });
  await expect(source.introspect({}, { signal: AbortSignal.abort() })).rejects.toThrow();
  expect(log).toMatchObject({ connects: 1, closes: 1 });
});
