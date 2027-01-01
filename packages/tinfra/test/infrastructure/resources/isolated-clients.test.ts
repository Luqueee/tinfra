import { createRequire } from 'node:module';
import { MongoClient, ObjectId } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { external } from '../../../src/infrastructure';
import { docker } from '../../../src/infrastructure/engines';
import { mongo, mysql, postgres } from '../../../src/infrastructure/resources';
import type { DatabaseSchema } from '../../../src/protocols';
import { tinfra } from '../../../src/runtime/environment';

/** The client a binding hands a test, on each real server, so it needs Docker. */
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

/** The private copy of one test, as the shared table below uses it. */
interface Copy extends AsyncDisposable {
  insert(id: number): Promise<unknown>;
  ids(): Promise<readonly unknown[]>;
  /** Starts an operation the server will not answer. */
  hang(): Promise<unknown>;
  /** Whether the server is working on that operation. */
  hanging(): Promise<boolean>;
}

interface Server extends AsyncDisposable {
  readonly url: string;
  test(): Promise<Copy>;
  /** Everything on the server that a write could change. */
  contents(): Promise<unknown>;
}

async function postgresServer(): Promise<Server> {
  const migrate = script(`const { Client } = require(${at('pg')});
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();`);
  const project = tinfra
    .use(docker())
    .bind('db', postgres({ migrate, schema }), { isolate: 'test' });
  const session = await project.runtime.session(['db']);
  const owner = await session.test(['db']);
  const { url, client } = owner.values.db;
  return {
    url,
    contents: () =>
      client.sql`SELECT datname, (SELECT count(*) FROM users) AS users FROM pg_database ORDER BY 1`,
    test: async () => {
      const own = await session.test(['db']);
      const db = own.values.db.client;
      return {
        insert: (id) => db.insert('users', { id, name: 'a' }),
        ids: async () => (await db.find('users')).map((row) => row.id),
        hang: () => db.sql`SELECT pg_sleep(600)`,
        hanging: async () => {
          const running = await client.sql`SELECT pid FROM pg_stat_activity
            WHERE state = 'active' AND query LIKE 'SELECT pg_sleep%'`;
          return running.length > 0;
        },
        [Symbol.asyncDispose]: () => own.close(),
      };
    },
    [Symbol.asyncDispose]: () => session.close(),
  };
}

async function mysqlServer(): Promise<Server> {
  const migrate = script(`const { createConnection } = require(${at('mysql2/promise')});
    const db = await createConnection({ uri: process.env.DATABASE_URL });`);
  const project = tinfra.use(docker()).bind('db', mysql({ migrate, schema }), { isolate: 'test' });
  const session = await project.runtime.session(['db']);
  const owner = await session.test(['db']);
  const { url, client } = owner.values.db;
  return {
    url,
    contents: () =>
      client.sql`SELECT schema_name, (SELECT count(*) FROM users) AS users
        FROM information_schema.schemata ORDER BY 1`,
    test: async () => {
      const own = await session.test(['db']);
      const db = own.values.db.client;
      return {
        insert: (id) => db.insert('users', { id, name: 'a' }),
        ids: async () => (await db.find('users')).map((row) => row.id),
        hang: () => db.sql`SELECT SLEEP(600)`,
        hanging: async () => {
          const running = await client.sql`SELECT id FROM information_schema.processlist
            WHERE info LIKE 'SELECT SLEEP%'`;
          return running.length > 0;
        },
        [Symbol.asyncDispose]: () => own.close(),
      };
    },
    [Symbol.asyncDispose]: () => session.close(),
  };
}

async function mongoServer(): Promise<Server> {
  const project = tinfra.use(docker()).bind('db', mongo({ database: 'app' }), { fresh: 'test' });
  const session = await project.runtime.session(['db']);
  const owner = await session.test(['db']);
  const { url } = owner.values.db;
  const raw = await new MongoClient(url).connect();
  return {
    url,
    contents: async () => (await raw.db().admin().listDatabases()).databases.map((db) => db.name),
    test: async () => {
      const own = await session.test(['db']);
      const db = own.values.db.client;
      // A MongoDB of its own, whose writes a second client can stop.
      const admin = await new MongoClient(own.values.db.url).connect();
      return {
        insert: (id) => db.insert('users', { _id: id, name: 'a' }),
        ids: async () => (await db.find('users')).map((document) => document['_id']),
        hang: async () => {
          await admin.db('admin').command({ fsync: 1, lock: true });
          return db.insert('users', { name: 'never' });
        },
        hanging: async () => {
          const inserting = [{ $currentOp: {} }, { $match: { 'command.insert': 'users' } }];
          return (await admin.db('admin').aggregate(inserting).toArray()).length > 0;
        },
        [Symbol.asyncDispose]: async () => {
          await own.close();
          await admin.close();
        },
      };
    },
    [Symbol.asyncDispose]: async () => {
      await raw.close();
      await session.close();
    },
  };
}

const definitions = {
  postgres: postgres({ schema }),
  mysql: mysql({ schema }),
  mongodb: mongo({ database: 'app' }),
};

describe.each([
  { name: 'postgres' as const, serve: postgresServer },
  { name: 'mysql' as const, serve: mysqlServer },
  { name: 'mongodb' as const, serve: mongoServer },
])('the client of a $name binding', ({ name, serve }) => {
  it('reads and inserts in the private copy of its own test', async () => {
    await using server = await serve();
    await using first = await server.test();
    await using second = await server.test();
    await first.insert(2);
    await first.insert(1);
    expect(await first.ids()).toStrictEqual([1, 2]);
    await expect(first.insert(1)).rejects.toThrow(/unique|duplicate/);
    expect(await second.ids()).toStrictEqual([]);
  }, 300_000);

  it('cancels what is still running when its test ends, and refuses what comes after', async () => {
    await using server = await serve();
    const copy = await server.test();
    const pending = expect(copy.hang()).rejects.toThrow();
    await expect.poll(() => copy.hanging(), { timeout: 60_000 }).toBe(true);
    await copy[Symbol.asyncDispose]();
    await pending;
    await expect(copy.ids()).rejects.toThrow('closed');
  }, 300_000);

  it('gives a borrowed target no client and writes nothing on it', async () => {
    await using server = await serve();
    const before = await server.contents();
    const borrowed = tinfra
      .bind('db', definitions[name])
      .with({ db: external({ url: server.url }) });
    await using env = await borrowed.start({ needs: ['db'] });
    expect(env.values.db).not.toHaveProperty('client');
    await env.close();
    expect(await server.contents()).toStrictEqual(before);
  }, 300_000);
});

describe('the identity of a MongoDB document', () => {
  it('is the ObjectId the database gave, not a string spelled the same', async () => {
    const project = tinfra.use(docker()).bind('db', mongo({ database: 'app' }));
    await using session = await project.runtime.session(['db']);
    await using own = await session.test(['db']);
    const db = own.values.db.client;
    const { _id } = await db.insert('users', { name: 'a' });
    if (!(_id instanceof ObjectId)) throw new Error('The database gave no ObjectId');
    expect(await db.get('users', _id)).toStrictEqual({ _id, name: 'a' });
    expect(await db.get('users', _id.toHexString())).toBeUndefined();
  }, 180_000);
});
