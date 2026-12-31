import { Binary, ObjectId, UUID } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { documentClient } from '../../../../src/runtime/databases/documents/client';
import { openCollections } from '../../../../src/runtime/databases/documents/collections';
import type { CollectionDriver } from '../../../../src/runtime/databases/documents/driver';
import { misuse } from '../support';
import { bsonCollections, bsonDocuments } from './bson';

/** A document whose `_id` the schema rewrites only once BSON gave its bytes back. */
type Blob = Record<string, unknown>;
const rewritten = (given: Blob) => given['blob'] instanceof Binary;
const writingId = z.custom<Blob>().superRefine((given) => {
  if (rewritten(given)) given['_id'] = String(given['_id']);
});
const rewrites: [string, z.ZodType<Blob>][] = [
  [
    'answering another',
    z
      .custom<Blob>()
      .transform((given) => (rewritten(given) ? { ...given, _id: String(given['_id']) } : given)),
  ],
  ['writing into it', writingId],
];

const counting: [string, z.ZodType<{ nested: { n: number } }>][] = [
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
];

async function published(things: z.ZodType) {
  const { driver, collections } = bsonDocuments();
  const db = await documentClient(driver, {}, { database: 'app', collections: { things } });
  return { db, rows: () => collections.get('things') ?? [] };
}

const made = () => ({
  bytes: Buffer.from('a'),
  binary: new Binary(Buffer.from('a'), 5),
  id: new ObjectId('0123456789abcdef01234567'),
  at: new Date(5),
});

describe('a prepared insert of the document client', () => {
  it('refuses a schema that writes into the view it validates', async () => {
    const scribbling = z.custom<Buffer | Binary>().superRefine((given) => {
      if (given instanceof Binary) given.buffer.fill(0);
    });
    const { db, rows } = await published(z.object({ value: scribbling }));
    await using _ = db;
    await expect(db.insert('things', { value: Buffer.from('a') })).rejects.toThrow(
      'has to describe the stored document',
    );
    expect(rows()).toHaveLength(0);
  });

  it.each(rewrites)('refuses a schema that changes _id by %s', async (_name, things) => {
    const { db, rows } = await published(things);
    await using _ = db;
    const given = { _id: 42, blob: Buffer.from([1]) };
    await expect(db.insert('things', given)).rejects.toThrow('has to describe the stored document');
    expect(rows()).toHaveLength(0);
    expect(given).toStrictEqual({ _id: 42, blob: Buffer.from([1]) });
  });

  it.each(counting)('refuses a schema that counts up by %s', async (_name, things) => {
    const { db, rows } = await published(things);
    await using _ = db;
    const given = { nested: { n: 1 } };
    await expect(db.insert('things', given)).rejects.toThrow('has to describe the stored document');
    expect(rows()).toHaveLength(0);
    expect(given).toStrictEqual({ nested: { n: 1 } });
  });

  it('gives the schema a copy that keeps the types of BSON and Buffer', async () => {
    const seen: unknown[] = [];
    const things = z.custom<ReturnType<typeof made>>().superRefine((given) => {
      if (seen.push(given) > 1) return;
      expect(given).toStrictEqual(made());
      given.bytes.fill(0);
      given.binary.buffer.fill(0);
      given.id.id.fill(0);
      given.at.setTime(0);
    });
    const { db } = await published(things);
    await using _ = db;
    const given = made();
    await db.insert('things', given).catch(() => undefined);
    expect(seen.length).toBeGreaterThan(0);
    expect(given).toStrictEqual(made());
  });

  it('refuses a schema that changes the given _id in its first validation', async () => {
    const things = z.object({ _id: z.coerce.string() });
    const { db, rows } = await published(things);
    await using _ = db;
    await expect(db.insert('things', { _id: 42 })).rejects.toThrow('changes _id');
    expect(rows()).toHaveLength(0);
  });

  it('accepts a schema that gives the stored bytes as a Buffer every time', async () => {
    const value = z
      .union([z.instanceof(Buffer), z.instanceof(Binary)])
      .transform((given) => (given instanceof Binary ? Buffer.from(given.buffer) : given));
    const { db, rows } = await published(z.object({ value }));
    await using _ = db;
    const inserted = await db.insert('things', { value: Buffer.from('a') });
    expect(inserted).toStrictEqual({ value: Buffer.from('a') });
    expect(rows()).toHaveLength(1);
  });

  it('writes the given _id that the schema leaves out of its output', async () => {
    const { db, rows } = await published(z.object({ n: z.number() }));
    await using _ = db;
    await expect(misuse(db, 'insert', 'things', { _id: 42, n: 1 })).resolves.toStrictEqual({
      n: 1,
    });
    expect(rows()).toStrictEqual([{ _id: 42, n: 1 }]);
    await expect(db.get('things', { _id: 42 })).resolves.toStrictEqual({ n: 1 });
  });

  it('gives no _id when the schema strips it, and keeps its defaults', async () => {
    const things = z.object({ n: z.number(), on: z.boolean().default(true) });
    const { db, rows } = await published(things);
    await using _ = db;
    await expect(db.insert('things', { n: 1 })).resolves.toStrictEqual({ n: 1, on: true });
    expect(rows()).toStrictEqual([{ _id: 'id-1', n: 1, on: true }]);
  });
});

/** The collections of a technology whose identities are those of BSON. */
async function written(things: z.ZodType) {
  const { driver, collections: stored } = bsonCollections();
  const identified: CollectionDriver = {
    ...driver,
    async connect(outputs, options) {
      const connection = await driver.connect(outputs, options);
      return {
        ...connection,
        identifies: (value): value is unknown =>
          value instanceof ObjectId || value instanceof Binary,
      };
    },
  };
  const db = await openCollections(
    identified,
    {},
    { database: 'app', collections: { things }, signal: new AbortController().signal },
  );
  return { db, stored };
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

const writingBytes = z.custom<Blob>().superRefine((given) => {
  if (given['_id'] !== undefined) scribble(given['_id']);
});

describe.each(mutable)('the bytes of %s that a schema writes into', (_name, make) => {
  it('are refused by the collections before writing', async () => {
    const { db, stored } = await written(writingBytes);
    await using _ = db;
    await expect(Promise.resolve(misuse(db, 'insert', 'things', { _id: make() }))).rejects.toThrow(
      'changes _id',
    );
    expect(stored.get('things') ?? []).toHaveLength(0);
  });

  it('are refused by the collections on read', async () => {
    const { db, stored } = await written(writingBytes);
    await using _ = db;
    stored.set('things', [{ _id: make() }]);
    await expect(db.find('things')).rejects.toThrow('changes _id');
  });

  it('are refused when only the second validation writes them', async () => {
    let validations = 0;
    const late = z.custom<Blob>().superRefine((given) => {
      if ((validations += 1) === 2) scribble(given['_id']);
    });
    const { db, stored } = await written(late);
    await using _ = db;
    await expect(Promise.resolve(misuse(db, 'insert', 'things', { _id: make() }))).rejects.toThrow(
      'describe the stored document',
    );
    expect(stored.get('things') ?? []).toHaveLength(0);
  });
});

describe('an _id that a schema writes into', () => {
  it('is refused by the collections before writing and on read', async () => {
    const { driver, collections: stored } = bsonCollections();
    await using db = await openCollections(
      driver,
      {},
      { database: 'app', collections: { things: writingId }, signal: new AbortController().signal },
    );
    await expect(db.insert('things', { _id: 42, blob: Buffer.from([1]) })).rejects.toThrow(
      'changes _id',
    );
    expect(stored.get('things') ?? []).toHaveLength(0);
    stored.set('things', [{ _id: 7, blob: new Binary(Buffer.from([1])) }]);
    await expect(db.find('things')).rejects.toThrow('changes _id');
  });
});
