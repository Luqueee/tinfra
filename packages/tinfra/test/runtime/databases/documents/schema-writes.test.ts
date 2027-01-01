import { Binary, ObjectId, UUID } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Document, DocumentDriver } from '../../../../src/runtime/databases/documents/driver';
import { misuse } from '../support';
import { bsonCollections, bsonThings } from './bson';

/** The schema rewrites `_id` only once BSON gave the bytes back. */
const rewritten = (given: Document) => given['blob'] instanceof Binary;
const writingId = z.custom<Document>().superRefine((given) => {
  if (rewritten(given)) Reflect.set(given, '_id', String(given['_id']));
});

describe('a schema that changes what is stored', () => {
  it.each<[string, z.ZodType]>([
    [
      'answering another',
      z
        .custom<Document>()
        .transform((given) => (rewritten(given) ? { ...given, _id: String(given['_id']) } : given)),
    ],
    ['writing into it', writingId],
  ])('is refused when it changes _id by %s', async (_name, things) => {
    const { db, rows } = await bsonThings(things);
    await using _ = db;
    const given = { _id: 42, blob: Buffer.from([1]) };
    await expect(Promise.resolve(misuse(db, 'insert', 'things', given))).rejects.toThrow(
      'has to describe the stored document',
    );
    expect(rows()).toHaveLength(0);
    expect(given).toStrictEqual({ _id: 42, blob: Buffer.from([1]) });
  });

  it.each<[string, z.ZodType]>([
    [
      'answering',
      z
        .object({ nested: z.object({ n: z.number() }) })
        .transform(({ nested }) => ({ nested: { n: nested.n + 1 } })),
    ],
    [
      'writing into what it was given',
      z.custom<{ nested: { n: number } }>().superRefine((given) => {
        given.nested.n += 1;
      }),
    ],
  ])('is refused when it counts up by %s', async (_name, things) => {
    const { db, rows } = await bsonThings(things);
    await using _ = db;
    const given = { nested: { n: 1 } };
    await expect(Promise.resolve(misuse(db, 'insert', 'things', given))).rejects.toThrow(
      'has to describe the stored document',
    );
    expect(rows()).toHaveLength(0);
    expect(given).toStrictEqual({ nested: { n: 1 } });
  });
});

const made = () => ({
  bytes: Buffer.from('a'),
  binary: new Binary(Buffer.from('a'), 5),
  id: new ObjectId('0123456789abcdef01234567'),
  at: new Date(5),
});

describe('what a schema is given for a write', () => {
  it('is a copy that keeps the types of BSON and Buffer', async () => {
    const seen: unknown[] = [];
    const things = z.custom<ReturnType<typeof made>>().superRefine((given) => {
      if (seen.push(given) > 1) return;
      expect(given).toStrictEqual(made());
      given.bytes.fill(0);
      given.binary.buffer.fill(0);
      given.id.id.fill(0);
      given.at.setTime(0);
    });
    const { db } = await bsonThings(things);
    await using _ = db;
    const given = made();
    await Promise.resolve(misuse(db, 'insert', 'things', given)).catch(() => undefined);
    expect(seen.length).toBeGreaterThan(0);
    expect(given).toStrictEqual(made());
  });

  it('keeps the given _id that the schema leaves out of its output', async () => {
    const { db, rows } = await bsonThings(z.object({ n: z.number() }));
    await using _ = db;
    const inserted = await db.insert('things', { _id: 42, n: 1 });
    expect(inserted).toStrictEqual({ n: 1, _id: 42 });
    expect(rows()).toStrictEqual([{ _id: 42, n: 1 }]);
    expect(await misuse(db, 'get', 'things', 42)).toStrictEqual({ n: 1, _id: 42 });
  });
});

/** The collections of a technology whose identities are those of BSON. */
function bsonIdentities() {
  const memory = bsonCollections();
  const driver: DocumentDriver = {
    ...memory.driver,
    async connect(outputs, settings) {
      const connection = await memory.driver.connect(outputs, settings);
      return {
        ...connection,
        identifies: (value): value is unknown =>
          value instanceof ObjectId || value instanceof Binary,
      };
    },
  };
  return { ...memory, driver };
}

/** Identities whose bytes a schema can write into without giving another object. */
const mutable: [string, () => ObjectId | UUID][] = [
  ['an ObjectId', () => new ObjectId('0123456789abcdef01234567')],
  ['a UUID', () => new UUID('01234567-89ab-4def-8123-456789abcdef')],
];

const scribble = (id: unknown) => {
  if (id instanceof ObjectId) id.id[0] = 255;
  if (id instanceof Binary) id.buffer[0] = 255;
};

const writingBytes = z.custom<Document>().superRefine((given) => {
  if (given['_id'] !== undefined) scribble(given['_id']);
});

describe.each(mutable)('the bytes of %s that a schema writes into', (_name, make) => {
  it('are refused before writing', async () => {
    const { db, rows } = await bsonThings(writingBytes, bsonIdentities());
    await using _ = db;
    await expect(Promise.resolve(misuse(db, 'insert', 'things', { _id: make() }))).rejects.toThrow(
      'changes _id',
    );
    expect(rows()).toHaveLength(0);
  });

  it('are refused on read', async () => {
    const server = bsonIdentities();
    const { db } = await bsonThings(writingBytes, server);
    await using _ = db;
    server.collections.set('things', [{ _id: make() }]);
    await expect(db.find('things')).rejects.toThrow('changes _id');
  });

  it('are refused when only the second validation writes them', async () => {
    let validations = 0;
    const late = z.custom<Document>().superRefine((given) => {
      if ((validations += 1) === 2) scribble(given['_id']);
    });
    const { db, rows } = await bsonThings(late, bsonIdentities());
    await using _ = db;
    await expect(Promise.resolve(misuse(db, 'insert', 'things', { _id: make() }))).rejects.toThrow(
      'describe the stored document',
    );
    expect(rows()).toHaveLength(0);
  });
});

describe('an _id that a schema writes into', () => {
  it('is refused before writing and on read', async () => {
    const server = bsonCollections();
    const { db, rows } = await bsonThings(writingId, server);
    await using _ = db;
    await expect(
      Promise.resolve(misuse(db, 'insert', 'things', { _id: 42, blob: Buffer.from([1]) })),
    ).rejects.toThrow('changes _id');
    expect(rows()).toHaveLength(0);
    server.collections.set('things', [{ _id: 7, blob: new Binary(Buffer.from([1])) }]);
    await expect(db.find('things')).rejects.toThrow('changes _id');
  });
});
