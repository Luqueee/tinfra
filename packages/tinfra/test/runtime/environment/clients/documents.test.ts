import { external } from '../../../../src/infrastructure';
import type { DocumentSource } from '../../../../src/runtime';
import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';

/** A resource that offers a document client and records what it was asked for. */
function documents(order: string[]) {
  const source: DocumentSource = {
    client: async (outputs, options) => {
      order.push(
        `open ${outputs['url']} ${options.database} ${Object.keys(options.collections ?? {}).join(',')}`,
      );
      return {
        get: async () => undefined,
        find: async () => [],
        count: async () => 3,
        insert: async (_collection, document) => document,
        [Symbol.asyncDispose]: async () => void order.push('close client'),
      };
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
        outputs: { url: 'fake://mongo' },
        ready: async () => {},
        release: async () => void order.push('release'),
      }),
    },
    documents: source,
  };
}

const schema = {
  '~standard': { version: 1 as const, vendor: 'test', validate: (value: unknown) => ({ value }) },
};

it('hands the test a document client of the declared database and schemas, closed before the resource is released', async () => {
  const order: string[] = [];
  const t = tinfra.bind('mongo', documents(order), {
    documents: { database: 'app', collections: { bots: schema } },
  });
  await using env = await t.start({ needs: ['mongo'] });
  expect(env.values.mongo.url).toBe('fake://mongo');
  expect(await env.values.mongo.client.count('bots')).toBe(3);
  await env[Symbol.asyncDispose]();
  expect(order).toEqual(['open fake://mongo app bots', 'close client', 'release']);
});

it('works without schemas and keeps the client through with()', async () => {
  const t = tinfra
    .bind('mongo', external({ url: 'x' }), { documents: { database: 'app' } })
    .with({ mongo: documents([]) });
  await using env = await t.start({ needs: ['mongo'] });
  expect(await env.values.mongo.client.find('bots')).toEqual([]);
});

it('says so when the resource offers no client, as a borrowed database never does', async () => {
  const t = tinfra.bind('mongo', external({ url: 'x' }), { documents: { database: 'app' } });
  await expect(t.start({ needs: ['mongo'] })).rejects.toThrow('offers no document client');
});
