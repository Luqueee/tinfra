import { Binary, Decimal128, Int32, Long, ObjectId, Timestamp, UUID } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { documentClient } from '../../../../src/runtime/databases/documents/collections';
import { misuse } from '../support';
import { bsonCollections, bsonThings } from './bson';

class Point {
  x = 1;
}

const refused: [string, z.ZodType, unknown][] = [
  ['a Buffer', z.instanceof(Buffer), Buffer.from('a')],
  ['a Uint8Array', z.instanceof(Uint8Array), new Uint8Array([1])],
  ['an ArrayBuffer', z.instanceof(ArrayBuffer), new ArrayBuffer(1)],
  ['a Long', z.instanceof(Long), Long.fromNumber(5)],
  ['an Int32', z.instanceof(Int32), new Int32(5)],
  ['a Map', z.map(z.string(), z.number()), new Map([['a', 1]])],
  ['a Set', z.set(z.number()), new Set([1])],
  ['an instance of a class', z.instanceof(Point), new Point()],
  ['an undefined inside an array', z.array(z.string().optional()), [undefined]],
  ['a RegExp with the u flag', z.custom((v) => v instanceof RegExp && v.flags === 'u'), /a/u],
  [
    'an object shaped as a DBRef',
    z.object({ $ref: z.string(), $id: z.string() }),
    { $ref: 'a', $id: 'b' },
  ],
];

const bytes = Buffer.from('0123456789abcdef');

const kept: [string, z.ZodType, unknown][] = [
  ...[0, 2, 5, 128].map((subtype): [string, z.ZodType, unknown] => [
    `a Binary of subtype ${subtype}`,
    z.custom((v) => v instanceof Binary && v.sub_type === subtype),
    new Binary(bytes, subtype),
  ]),
  ['a Binary of subtype 4', z.instanceof(Binary), new Binary(bytes, 4).toUUID()],
  ['a UUID', z.instanceof(UUID), new UUID()],
  ['a Date', z.date(), new Date(5)],
  ['a Decimal128', z.instanceof(Decimal128), Decimal128.fromString('1.5')],
  ['a Timestamp', z.instanceof(Timestamp), new Timestamp({ t: 1, i: 1 })],
  ['an ObjectId', z.instanceof(ObjectId), new ObjectId()],
];

const either = z.union([z.instanceof(Buffer), z.instanceof(Binary)]);

describe('a document that BSON gives back', () => {
  it.each(refused)('is refused before writing with %s', async (_name, value, given) => {
    const { db, rows } = await bsonThings(z.object({ value }));
    await using _ = db;
    await expect(Promise.resolve(misuse(db, 'insert', 'things', { value: given }))).rejects.toThrow(
      /has to describe the stored document.*A document of things does not match its schema/,
    );
    expect(rows()).toHaveLength(0);
  });

  it.each(kept)('is stored and read with %s', async (_name, value, given) => {
    const { db, rows } = await bsonThings(z.object({ value }));
    await using _ = db;
    const inserted = await db.insert('things', { value: given });
    expect(inserted).toHaveProperty('value', given);
    expect(await db.find('things')).toStrictEqual([inserted]);
    expect(rows()).toHaveLength(1);
  });

  it('is inserted with bytes a union admits in both forms, and given as a read does', async () => {
    const { db, rows } = await bsonThings(z.object({ value: either }));
    await using _ = db;
    const inserted = await db.insert('things', { value: Buffer.from('a') });
    expect(inserted).toHaveProperty('value', new Binary(Buffer.from('a')));
    expect(await db.find('things')).toStrictEqual([inserted]);
    expect(rows()).toHaveLength(1);
  });
});

describe('the stored form and the schema', () => {
  it('refuses a schema that writes into the view, and keeps the input', async () => {
    const scribbling = z.custom<Buffer | Binary>().superRefine((given) => {
      if (given instanceof Binary) given.buffer.fill(0);
    });
    const { db, rows } = await bsonThings(z.object({ value: scribbling }));
    await using _ = db;
    const given = { value: Buffer.from('a') };
    await expect(db.insert('things', given)).rejects.toThrow('has to describe the stored document');
    expect(rows()).toHaveLength(0);
    expect(given).toStrictEqual({ value: Buffer.from('a') });
  });

  it('keeps bytes and subtype when a schema reads another form', async () => {
    const value = either.transform((v) => (v instanceof Binary ? Buffer.from(v.buffer) : v));
    const subtyped = z.custom<Binary>((v) => v instanceof Binary && v.sub_type === 5);
    const { db, rows } = await bsonThings(z.object({ value, kept: subtyped }));
    await using _ = db;
    const given = {
      value: Buffer.from('a'),
      kept: new Binary(Buffer.from('b'), 5),
    };
    const inserted = await db.insert('things', given);
    expect(inserted.value).toStrictEqual(Buffer.from('a'));
    expect(rows()).toMatchObject([{ value: new Binary(Buffer.from('a')), kept: given.kept }]);
  });

  it('is validated again only when it differs from what was validated', async () => {
    let validations = 0;
    const things = z.object({
      n: z.number().refine(() => (validations += 1) > 0),
    });
    const { db } = await bsonThings(things);
    await using _ = db;
    await db.insert('things', { n: 1 });
    // Two before the write, one for the stored document it gives back.
    expect(validations).toBe(3);
  });

  it('is not asked for without a schema', async () => {
    const memory = bsonCollections();
    const { driver } = memory;
    await using db = await documentClient(
      {
        ...driver,
        async connect(outputs, options) {
          const connection = await driver.connect(outputs, options);
          return {
            ...connection,
            stored: () => {
              throw new Error('asked for');
            },
          };
        },
      },
      {},
      { database: 'app', signal: new AbortController().signal },
    );
    await expect(db.insert('things', { value: 1 })).resolves.toMatchObject({
      value: 1,
    });
  });
});
