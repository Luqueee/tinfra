import { expectTypeOf } from 'vitest';
import { z } from 'zod';
import type { RelationalDriver } from '../../../src/runtime/databases/relational/driver';
import type { NamedRow, SqlDriver } from '../../../src/runtime/databases/relational/sql';
import { relationalClient } from '../../../src/runtime/databases/relational/tables';
import type { DatabaseSchema } from '../../../src/runtime/databases/schema';

const schema = {
  users: {
    columns: {
      id: { type: 'number', nullable: false, default: true },
      email: { type: 'string', nullable: false },
      bio: { type: 'string', nullable: true },
      settings: { type: 'json', nullable: true },
    },
    primaryKey: ['id'],
  },
  invoices: {
    columns: {
      id: { type: 'string', nullable: false },
      total: { type: 'number', nullable: false },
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
} as const satisfies DatabaseSchema;

declare const named: SqlDriver<'named'>;
declare const dynamic: SqlDriver;
declare const plain: RelationalDriver;
declare const signal: AbortSignal;
declare const either: 'users' | 'invoices';

const db = await relationalClient(named, {}, { schema, signal });

const user = await db.one('users', { email: 'a', bio: null });
expectTypeOf(user.email).toEqualTypeOf<string>();
expectTypeOf(user.bio).toEqualTypeOf<string | null>();
expectTypeOf((await db.get('users', 1))?.id).toEqualTypeOf<number | undefined>();
await db.get('pairs', { tenant: 'a', n: 1 });
await db.first('users', { id: 1 });
await db.one('events', { kind: 'x' });
await db.find('events');
await db.count('events');
await db.insert('users', { email: 'a' });
await db.insert(either === 'users' ? 'users' : 'users', { email: 'a' });

// @ts-expect-error -- a keyless table has no get
await db.get('events', 'x');
// @ts-expect-error -- a keyless table has no first
await db.first('events');
// @ts-expect-error -- unknown table
await db.find('ghosts');
// @ts-expect-error -- unknown column
await db.find('users', { nope: 1 });
// @ts-expect-error -- wrong type
await db.find('users', { id: '1' });
// @ts-expect-error -- null on a column that is not nullable
await db.find('users', { email: null });
// @ts-expect-error -- a JSON column does not compare
await db.count('users', { settings: 'x' });
// @ts-expect-error -- a missing key component
await db.get('pairs', { tenant: 'a' });
// @ts-expect-error -- a filter is not a key
await db.get('pairs', { tenant: 'a', n: 1, extra: 1 });
// @ts-expect-error -- a scalar key is not an object
await db.get('users', { id: 1 });
// @ts-expect-error -- a required column is missing
await db.insert('users', {});
// @ts-expect-error -- the row of one table under a name that may be another
await db.insert(either, { email: 'a' });
// @ts-expect-error -- the row of the other table under the same name
await db.insert(either, { id: 'i', total: 1 });
// @ts-expect-error -- the keys of these tables differ in type
await db.get(either, 1);

const totals = z.object({ total: z.number() }).transform(({ total }) => ({ euros: total / 100 }));
expectTypeOf(await db.sql`SELECT 1`).toEqualTypeOf<readonly NamedRow[]>();
expectTypeOf(await db.sql.one`SELECT 1`).toEqualTypeOf<NamedRow>();
expectTypeOf(await db.sql(totals)`SELECT ${1}`).toEqualTypeOf<readonly { euros: number }[]>();
expectTypeOf(await db.sql.one(totals)`SELECT 1`).toEqualTypeOf<{ euros: number }>();
// @ts-expect-error -- bigint is not a parameter: exact integers travel as strings
await db.sql`SELECT ${1n}`;
// @ts-expect-error -- an object is not a parameter
await db.sql`SELECT ${{}}`;
// @ts-expect-error -- the tag is not a string executor
db.sql('SELECT 1');
// @ts-expect-error -- rows are read only
(await db.sql`SELECT 1`).push({});

const wide: SqlDriver = named;
const unnamed = await relationalClient(wide, {}, { schema, signal });
expectTypeOf(await unnamed.sql`SELECT 1`).toEqualTypeOf<readonly unknown[]>();
expectTypeOf(
  await (
    await relationalClient(dynamic, {}, { signal })
  ).sql.one`x`,
).toEqualTypeOf<unknown>();

const erased: RelationalDriver = named;
// The capability is not proven by the type of an erased driver, nor had by a plain one.
expectTypeOf(await relationalClient(erased, {}, { schema, signal })).not.toHaveProperty('sql');
expectTypeOf(await relationalClient(plain, {}, { schema, signal })).not.toHaveProperty('sql');

const bare = await relationalClient(named, {}, { signal });
await bare.sql`SELECT 1`;
// @ts-expect-error -- without a generated schema there are no table helpers
await bare.find('users');

const broad: DatabaseSchema = schema;
const generic = await relationalClient(plain, {}, { schema: broad, signal });
await generic.get('anything', 'key');
