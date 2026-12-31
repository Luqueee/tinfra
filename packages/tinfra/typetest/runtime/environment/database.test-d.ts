import { external } from '../../../src/infrastructure';
import type { DatabaseSchema } from '../../../src/protocols';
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

const t = tinfra.bind('db', external({ url: 'postgres://db' }), { schema });

async function checks() {
  await using env = await t.start({ needs: ['db'] });
  const { client } = env.values.db;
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
