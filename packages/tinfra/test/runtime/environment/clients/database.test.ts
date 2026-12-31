import { external } from '../../../../src/infrastructure';
import type { RelationalClient, DatabaseSchema } from '../../../../src/protocols';
import type { SchemaSource } from '../../../../src/runtime';
import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';

const schema = {
  users: {
    columns: { id: { type: 'number', nullable: false }, name: { type: 'string', nullable: false } },
    primaryKey: ['id'],
  },
} as const satisfies DatabaseSchema;

/** A resource that offers a database client and records what happens to it. */
function database(order: string[]) {
  const source: SchemaSource = {
    introspect: async () => schema,
    client: async (outputs, given) => {
      order.push(`open ${outputs['url']} ${Object.keys(given).join()}`);
      const client: RelationalClient<typeof given> = {
        get: async () => undefined,
        find: async () => [],
        count: async () => 0,
        insert: () => Promise.reject(new Error('not used')),
        [Symbol.asyncDispose]: async () => void order.push('close client'),
      };
      return client;
    },
  };
  return {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'fake://db' },
        ready: async () => {},
        release: async () => void order.push('release'),
      }),
    },
    schema: source,
  };
}

it('hands the test a client built from the schema, and closes it before the resource is released', async () => {
  const order: string[] = [];
  const t = tinfra.bind('db', database(order), { schema });
  await using env = await t.start({ needs: ['db'] });
  expect(env.values.db.url).toBe('fake://db');
  expect(await env.values.db.client.count('users')).toBe(0);
  await env[Symbol.asyncDispose]();
  expect(order).toEqual(['open fake://db users', 'close client', 'release']);
});

it('keeps the client when a binding is redefined with with()', async () => {
  const order: string[] = [];
  const t = tinfra
    .bind('db', external({ url: 'x' }), { schema, startupTimeoutMs: 1000 })
    .with({ db: database(order) });
  await using env = await t.start({ needs: ['db'] });
  expect(await env.values.db.client.find('users')).toEqual([]);
});

it('says so when the resource offers no client', async () => {
  const t = tinfra.bind('db', external({ url: 'x' }), { schema });
  await expect(t.start({ needs: ['db'] })).rejects.toThrow('offers no database client');
});
