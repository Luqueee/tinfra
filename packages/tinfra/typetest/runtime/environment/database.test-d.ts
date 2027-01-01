import { external } from '../../../src/infrastructure';
import { mongo, mysql, postgres } from '../../../src/infrastructure/resources';
import type { DatabaseSchema } from '../../../src/protocols';
import type { NamedRow } from '../../../src/runtime/databases/relational/sql';
import { expectTypeOf } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';

const schema = {
  users: {
    columns: {
      id: { type: 'number', nullable: false, default: true },
      bio: { type: 'string', nullable: true },
      data: { type: 'json', nullable: false },
      name: { type: 'string', nullable: false },
      slug: { type: 'string', nullable: false, generated: true },
    },
    primaryKey: ['id'],
  },
  memberships: {
    columns: {
      user_id: { type: 'number', nullable: false },
      team: { type: 'string', nullable: false },
    },
    primaryKey: ['user_id', 'team'],
  },
} as const satisfies DatabaseSchema;

const t = tinfra.bind('db', postgres({ schema }), { isolate: 'test' });

async function checks() {
  await using env = await t.start({ needs: ['db'] });
  const { client } = env.values.db;
  // The type remembers that the client came from the resource; nothing with this name exists.
  expectTypeOf(env.values.db).not.toHaveProperty('implicitClient');
  expectTypeOf(env.values.db).not.toHaveProperty('~implicitClient');
  expectTypeOf(env.values.db.url).toEqualTypeOf<string>();
  const user = await client.get('users', 1);
  expectTypeOf(user).toEqualTypeOf<
    | {
        readonly id: number;
        readonly bio: string | null;
        readonly data: unknown;
        readonly name: string;
        readonly slug: string;
      }
    | undefined
  >();
  await client.get('memberships', { user_id: 1, team: 'a' });
  // @ts-expect-error -- a composite key is an object of its columns
  await client.get('memberships', 1);
  // @ts-expect-error -- not a table
  await client.find('missing');
  await client.find('users', { bio: null });
  // @ts-expect-error -- json columns cannot be compared
  await client.find('users', { data: {} });
  // @ts-expect-error -- wrong value type
  await client.count('users', { id: 'a' });
  expectTypeOf(await client.count('users')).toEqualTypeOf<number>();
  await client.insert('users', { data: {}, name: 'Ana' });
  await client.insert('users', { id: 3, bio: null, data: {}, name: 'Ana' });
  expectTypeOf(await client.sql`SELECT 1`).toEqualTypeOf<readonly NamedRow[]>();
  // @ts-expect-error -- a column without default or null must be provided
  await client.insert('users', { data: {} });
  // @ts-expect-error -- the database always generates this column
  await client.insert('users', { data: {}, name: 'Ana', slug: 'ana' });
  expectTypeOf(await client.insert('users', { data: {}, name: 'Ana' })).toEqualTypeOf<{
    readonly id: number;
    readonly bio: string | null;
    readonly data: unknown;
    readonly name: string;
    readonly slug: string;
  }>();
}
export type Checks = typeof checks;

const plain = tinfra.bind('db', mysql(), { clientScope: 'test' });
const documents = tinfra.bind('db', mongo({ database: 'app' }), { fresh: 'test' });
const nameless = tinfra.bind('db', mongo());
const borrowed = tinfra.bind('db', postgres({ schema })).with({ db: external({ url: 'x' }) });
const replaced = t.with({ db: postgres() });

async function declarations() {
  await using sql = await plain.start({ needs: ['db'] });
  await sql.values.db.client.sql`SELECT 1`;
  // @ts-expect-error -- without `schema` there are no tables
  await sql.values.db.client.find('users');
  await using other = await replaced.start({ needs: ['db'] });
  // @ts-expect-error -- the replacement declares no schema
  await other.values.db.client.find('users');
  await using store = await documents.start({ needs: ['db'] });
  expectTypeOf(await store.values.db.client.count('users')).toEqualTypeOf<number>();
  await using none = await nameless.start({ needs: ['db'] });
  expectTypeOf(none.values.db).not.toHaveProperty('client');
  await using outside = await borrowed.start({ needs: ['db'] });
  expectTypeOf(outside.values.db).not.toHaveProperty('client');
}
export type Declarations = typeof declarations;

// @ts-expect-error -- the schema is declared on the resource
tinfra.bind('db', postgres(), { schema });
// @ts-expect-error -- so are the database and its collections
tinfra.bind('db', mongo(), { documents: { database: 'app' } });
// @ts-expect-error -- collections need the database
mongo({ collections: {} });
// @ts-expect-error -- a client per test needs a client
tinfra.bind('db', mongo(), { clientScope: 'test' });
