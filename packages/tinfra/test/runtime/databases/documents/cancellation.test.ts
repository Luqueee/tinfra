import { describe, expect, it } from 'vitest';
import { openCollections } from '../../../../src/runtime/databases/documents/collections';
import { drain, gatedSchema, misuse } from '../support';
import { memoryCollections } from './memory-collections';

async function open(stops: number) {
  const gated = gatedSchema(stops);
  const memory = memoryCollections(true, true);
  memory.collections.set('things', [{ _id: 'a' }, { _id: 'b' }]);
  const controller = new AbortController();
  const db = await openCollections(
    memory.driver,
    {},
    {
      database: 'app',
      collections: { things: gated.schema },
      signal: controller.signal,
    },
  );
  return { ...gated, ...memory, db, controller };
}

type Client = Awaited<ReturnType<typeof open>>;

/** The two ways a client stops while something is pending, and what the pending call rejects with. */
const stops = [
  ['cancellation', (client: Client) => client.controller.abort(new Error('stop')), 'stop'],
  [
    'disposal',
    (client: Client) => void client.db[Symbol.asyncDispose](),
    'The database client is closed',
  ],
] as const;

describe.each(stops)('%s while a validator has not answered', (_how, stop, reason) => {
  it.each([
    ['find', 'things'],
    ['one', 'things', { _id: 'a' }],
    ['first', 'things'],
    ['get', 'things', 'a'],
  ])('rejects %s and validates nothing more', async (operation, ...args) => {
    const client = await open(1);
    const pending = misuse(client.db, operation, ...args);
    await client.stop.entered;
    stop(client);
    await expect(pending).rejects.toThrow(reason);
    client.stop.release();
    await drain();
    expect(client.seen.calls).toBe(1);
    expect(client.log.closes).toBe(1);
  });

  it.each([1, 2])('writes nothing when insert is stopped in validation %i', async (number) => {
    const client = await open(number);
    const pending = client.db.insert('things', { n: 1 });
    await client.stop.entered;
    stop(client);
    await expect(pending).rejects.toThrow(reason);
    client.stop.release();
    await drain();
    expect(client.log).toMatchObject({ inserts: 0, closes: 1 });
  });
});
