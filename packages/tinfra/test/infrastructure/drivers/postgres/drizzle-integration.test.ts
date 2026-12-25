import { fileURLToPath } from 'node:url';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { expect, it } from 'vitest';
import { docker, drizzleClient, postgres, tinfra } from '../../../../src';

const users = pgTable('users', { id: integer('id').primaryKey(), name: text('name').notNull() });
const migration = fileURLToPath(new URL('../../fixtures/drizzle/migrate.mjs', import.meta.url));

it('applies Drizzle migrations to a template and isolates typed clients', async () => {
  const t = tinfra.use(docker()).bind('db', postgres({ migrate: [process.execPath, migration] }), {
    isolate: 'test',
    clientScope: 'test',
    client: drizzleClient({ users }),
  });
  const session = await t.session(['db']);
  try {
    const first = await session.test(['db']);
    const second = await session.test(['db']);
    await first.values.db.client.insert(users).values({ id: 1, name: 'Ana' });
    expect(await first.values.db.client.select().from(users)).toEqual([{ id: 1, name: 'Ana' }]);
    expect(await second.values.db.client.select().from(users)).toEqual([]);
    await first.close();
    await second.close();
  } finally {
    await session.close();
  }
}, 120_000);
