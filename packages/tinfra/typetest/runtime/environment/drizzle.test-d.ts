import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { expectTypeOf } from 'vitest';
import { drizzleClient, postgres, tinfra } from '../../../src';

const users = pgTable('users', { id: integer('id').primaryKey(), name: text('name').notNull() });
const t = tinfra.bind('db', postgres(), {
  isolate: 'test',
  clientScope: 'test',
  client: drizzleClient({ users }),
});

async function checks() {
  const session = await t.session(['db']);
  const test = await session.test(['db']);
  const db = test.values.db.client;
  const rows = await db.select().from(users);
  expectTypeOf(rows).toEqualTypeOf<{ id: number; name: string }[]>();
  await db.insert(users).values({ id: 1, name: 'Ana' });
  // @ts-expect-error name must be a string
  await db.insert(users).values({ id: 1, name: 2 });
}
export type Checks = typeof checks;
