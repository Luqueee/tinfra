import { createRequire } from 'node:module';
import { ObjectId } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { docker } from '../../../src/infrastructure/engines';
import { mongo, mysql, postgres } from '../../../src/infrastructure/resources';
import type { DatabaseSchema } from '../../../src/protocols';
import { tinfra } from '../../../src/runtime/environment';

/** The client a binding hands a test, against real servers, so it needs Docker. */
const at = (name: string) => JSON.stringify(createRequire(import.meta.url).resolve(name));
const table = 'CREATE TABLE users (id int PRIMARY KEY, name varchar(20) NOT NULL)';
const script = (open: string) => [
  process.execPath,
  '-e',
  `(async () => {
     ${open}
     await db.query(${JSON.stringify(table)});
     await db.end();
   })().catch((error) => { console.error(error.message); process.exit(1); });`,
];
const schema = {
  users: {
    columns: { id: { type: 'number', nullable: false }, name: { type: 'string', nullable: false } },
    primaryKey: ['id'],
  },
} as const satisfies DatabaseSchema;

const technologies = [
  {
    name: 'postgres',
    resource: (migrate: string[]) => postgres({ migrate, schema }),
    migrate: script(`const { Client } = require(${at('pg')});
      const db = new Client({ connectionString: process.env.DATABASE_URL });
      await db.connect();`),
  },
  {
    name: 'mysql',
    resource: (migrate: string[]) => mysql({ migrate, schema }),
    migrate: script(`const { createConnection } = require(${at('mysql2/promise')});
      const db = await createConnection({ uri: process.env.DATABASE_URL });`),
  },
];

describe.each(technologies)('the client of an isolated $name', ({ resource, migrate }) => {
  it('reads and inserts in the private copy of its own test', async () => {
    const project = tinfra.use(docker()).bind('db', resource(migrate), { isolate: 'test' });
    await using session = await project.runtime.session(['db']);
    await using first = await session.test(['db']);
    await using second = await session.test(['db']);
    const db = first.values.db.client;
    await db.insert('users', { id: 2, name: 'b' });
    await db.insert('users', { id: 1, name: 'a' });
    expect(await db.find('users')).toStrictEqual([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ]);
    await expect(db.insert('users', { id: 1, name: 'again' })).rejects.toThrow('unique');
    expect(await db.count('users')).toBe(2);
    expect(await second.values.db.client.count('users')).toBe(0);
    await first.close();
    await expect(db.count('users')).rejects.toThrow('closed');
  }, 180_000);
});

describe('the client of a MongoDB of its own test', () => {
  it('reads and inserts by the identity the database gave', async () => {
    const project = tinfra.use(docker()).bind('db', mongo({ database: 'app' }), { fresh: 'test' });
    await using session = await project.runtime.session(['db']);
    await using first = await session.test(['db']);
    await using second = await session.test(['db']);
    const db = first.values.db.client;
    const { _id } = await db.insert('users', { name: 'a' });
    expect(await db.get('users', _id)).toStrictEqual({ _id, name: 'a' });
    if (!(_id instanceof ObjectId)) throw new Error('The database gave no ObjectId');
    expect(await db.get('users', _id.toHexString())).toBeUndefined();
    await expect(db.insert('users', { _id, name: 'again' })).rejects.toThrow('duplicate');
    expect(await second.values.db.client.count('users')).toBe(0);
    await first.close();
    await expect(db.count('users')).rejects.toThrow('closed');
  }, 180_000);
});
