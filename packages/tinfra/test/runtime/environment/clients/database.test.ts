import { expect, expectTypeOf, it } from 'vitest';
import { external } from '../../../../src/infrastructure';
import { mongo, postgres } from '../../../../src/infrastructure/resources';
import { tinfra } from '../../../../src/runtime/environment';

/** A resource that offers a data client and records what happens to it. */
function database(order: string[]) {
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
    dataClient: async (outputs: Readonly<Record<string, string>>) => {
      order.push(`open ${outputs['url']}`);
      return {
        count: async () => 0,
        [Symbol.asyncDispose]: async () => void order.push('close client'),
      };
    },
  };
}

it('hands the test the client of the resource, closed before the resource is released', async () => {
  const order: string[] = [];
  const t = tinfra.bind('db', database(order));
  await using env = await t.start({ needs: ['db'] });
  expect(env.values.db.url).toBe('fake://db');
  expect(await env.values.db.client.count()).toBe(0);
  await env[Symbol.asyncDispose]();
  expect(order).toEqual(['open fake://db', 'close client', 'release']);
});

it('leaves the client of the resource unopened when the binding brings its own', async () => {
  const order: string[] = [];
  const t = tinfra.bind('db', database(order), { client: async () => 'mine' });
  await using env = await t.start({ needs: ['db'] });
  expect(env.values.db.client).toBe('mine');
  expect(order).toEqual([]);
});

it('takes the client of a replacement, and none from a borrowed one', async () => {
  const order: string[] = [];
  const t = tinfra.bind('db', database(order));
  await using borrowed = await t.with({ db: external({ url: 'x' }) }).start({ needs: ['db'] });
  expect(borrowed.values.db).toEqual({ url: 'x' });
  expectTypeOf(borrowed.values.db).not.toHaveProperty('client');
  const owned = tinfra.bind('db', external({ url: 'x' })).with({ db: database(order) });
  await using env = await owned.start({ needs: ['db'] });
  expect(await env.values.db.client.count()).toBe(0);
});

it('refuses the options that moved to the resource', () => {
  for (const option of [{ schema: {} }, { documents: { database: 'app' } }])
    expect(() => tinfra.bind('db', external({ url: 'x' }), option as object)).toThrow(
      'declare `schema`',
    );
});

it('gives a document resource a client only when it names the database', () => {
  expect(mongo().dataClient).toBeUndefined();
  expect(mongo({ database: 'app' }).dataClient).toBeTypeOf('function');
  expect(postgres().dataClient).toBeTypeOf('function');
});
