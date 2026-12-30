import type { StandardSchemaV1 } from '@standard-schema/spec';
import { expect, it } from 'vitest';
import { drivers, conformance } from '../../../../src/runtime';
import { memoryDocumentDriver } from './memory-driver';

const botSchema: StandardSchemaV1<{ id: unknown }, { id: string; shard: number }> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) => {
      const id: unknown =
        typeof value === 'object' && value !== null ? Reflect.get(value, 'id') : undefined;
      if (typeof id !== 'string') return { issues: [{ message: 'must be text', path: ['id'] }] };
      return { value: { id, shard: 0 } };
    },
  },
};

it('inserts, reads, counts and filters through any driver', async () => {
  const { driver } = memoryDocumentDriver();
  await using client = await drivers.documentClient(driver, {}, { database: 'app' });
  const first = await client.insert('bots', { name: 'a', on: true });
  await client.insert('bots', { name: 'b', on: true });
  expect(first).toMatchObject({ _id: '1', name: 'a' });
  expect(await client.count('bots', { on: true })).toBe(2);
  expect(await client.find('bots', { name: 'b' })).toHaveLength(1);
  expect(await client.get('bots', { name: 'a' })).toEqual(first);
  expect(await client.get('bots', { name: 'none' })).toBeUndefined();
  expect(await client.find('empty')).toEqual([]);
});

it('rejects an invalid collection, filter or document before the driver is called', async () => {
  const { driver, collections } = memoryDocumentDriver();
  await using typed = await drivers.documentClient(driver, {}, { database: 'app' });
  // What a caller that ignores the types, or plain JavaScript, can pass.
  const client: {
    find(collection: unknown, filter?: unknown): Promise<unknown>;
    insert(collection: unknown, document: unknown): Promise<unknown>;
  } = typed;
  for (const name of ['', 'a$b', 'system.users', 1])
    await expect(client.find(name)).rejects.toThrow('collection must be');
  // An operator in a filter is how a value turns into a query: refuse it by its key and by its shape.
  await expect(client.find('c', { $where: '1' })).rejects.toThrow('top-level fields');
  await expect(client.find('c', { 'a.b': 1 })).rejects.toThrow('top-level fields');
  await expect(client.find('c', { n: { $gt: 1 } })).rejects.toThrow(
    'string, number, boolean or null',
  );
  await expect(client.find('c', [])).rejects.toThrow('must be an object');
  await expect(client.insert('c', { $set: 1 })).rejects.toThrow('cannot start with "$"');
  await expect(client.insert('c', 'text')).rejects.toThrow('must be an object');
  expect(collections.size).toBe(0);
});

it('validates inserts and reads by the schema of a collection, and leaves the others plain', async () => {
  const { driver, collections } = memoryDocumentDriver();
  await using client = await drivers.documentClient(
    driver,
    {},
    {
      database: 'app',
      collections: { bots: botSchema },
    },
  );
  const bot = await client.insert('bots', { id: 'b1' });
  expect(bot.shard).toBe(0);
  await expect(client.insert('bots', { id: 7 })).rejects.toThrow(
    'The document for bots does not match its schema: id: must be text',
  );
  collections.set('bots', [...(collections.get('bots') ?? []), { _id: '9', id: 5 }]);
  await expect(client.find('bots')).rejects.toThrow('A document of bots does not match its schema');
  expect(await client.insert('other', { anything: 1 })).toMatchObject({ anything: 1 });
});

it('closes the connection once, however often the client is disposed, and fails to open with the driver message', async () => {
  const { driver, log } = memoryDocumentDriver();
  const client = await drivers.documentClient(driver, {}, { database: 'app' });
  await client[Symbol.asyncDispose]();
  await client[Symbol.asyncDispose]();
  expect(log.closes).toBe(1);
  log.failWith = new Error('refused');
  await expect(drivers.documentClient(driver, {}, { database: 'app' })).rejects.toThrow('refused');
});

for (const check of conformance.document(memoryDocumentDriver().driver, {
  outputs: {},
  database: 'conf',
  prefix: 'c_',
}))
  it(`memory driver: ${check.name}`, async () => {
    await check.run();
  });
