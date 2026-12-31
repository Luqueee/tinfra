import { Binary, Decimal128, Int32, Long, ObjectId, Timestamp, UUID } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { documentClient } from '../../../../src/runtime/databases/documents/client';
import { openCollections } from '../../../../src/runtime/databases/documents/collections';
import {
  runCollectionDriverConformance,
  runDocumentDriverConformance,
  type DocumentConformanceCheck,
} from '../../../../src/runtime/databases/documents/conformance';
import type {
  CollectionDriver,
  Document,
  DocumentDriver,
} from '../../../../src/runtime/databases/documents/driver';
import { isolated } from '../../../../src/runtime/databases/documents/isolated';
import { misuse } from '../support';
import { bsonCollections, bsonDocuments, preparing } from './bson';
import { memoryCollections } from './memory-collections';
import { memoryDocumentDriver } from './memory-driver';

class Point {
  x = 1;
}

const cases: [string, z.ZodType, unknown][] = [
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
const signal = () => new AbortController().signal;

/** What the tests use of either client. */
interface Things extends AsyncDisposable {
  find(collection: 'things'): Promise<readonly unknown[]>;
}

interface Route {
  readonly route: string;
  readonly open: (
    field: z.ZodType,
  ) => Promise<{ readonly db: Things; readonly rows: () => readonly unknown[] }>;
}

const routes: Route[] = [
  {
    route: 'the collections',
    async open(field: z.ZodType) {
      const { driver, collections: stored } = bsonCollections();
      const collections = { things: z.object({ value: field }) };
      const db = await openCollections(
        driver,
        {},
        { database: 'app', collections, signal: signal() },
      );
      return { db, rows: () => stored.get('things') ?? [] };
    },
  },
  {
    route: 'the document client',
    async open(field: z.ZodType) {
      const { driver, collections } = bsonDocuments();
      const things = z.object({ value: field });
      const db = await documentClient(driver, {}, { database: 'app', collections: { things } });
      return { db, rows: () => collections.get('things') ?? [] };
    },
  },
];

describe.each(routes)('a document that BSON gives back to $route in another form', ({ open }) => {
  it.each(cases)('refuses before writing %s', async (_name, field, value) => {
    const { db, rows } = await open(field);
    await using _ = db;
    await expect(Promise.resolve(misuse(db, 'insert', 'things', { value }))).rejects.toThrow(
      /has to describe the stored document.*A document of things does not match its schema/,
    );
    expect(rows()).toHaveLength(0);
  });

  it.each(kept)('stores and reads %s', async (_name, field, value) => {
    const { db, rows } = await open(field);
    await using _ = db;
    const inserted = await misuse(db, 'insert', 'things', { value });
    expect(inserted).toHaveProperty('value', value);
    expect(await db.find('things')).toStrictEqual([inserted]);
    expect(rows()).toHaveLength(1);
  });

  it('inserts bytes a union admits in both forms, and gives them as a read does', async () => {
    const { db, rows } = await open(either);
    await using _ = db;
    const inserted = await misuse(db, 'insert', 'things', { value: Buffer.from('a') });
    expect(inserted).toHaveProperty('value', new Binary(Buffer.from('a')));
    expect(await db.find('things')).toStrictEqual([inserted]);
    expect(rows()).toHaveLength(1);
  });
});

describe('the stored form and the schema', () => {
  it('refuses a schema of the collections that writes into the view, and keeps the input', async () => {
    const scribbling = z.custom<Buffer | Binary>().superRefine((given) => {
      if (given instanceof Binary) given.buffer.fill(0);
    });
    const { driver, collections: stored } = bsonCollections();
    await using db = await openCollections(
      driver,
      {},
      {
        database: 'app',
        collections: { things: z.object({ value: scribbling }) },
        signal: signal(),
      },
    );
    const given = { value: Buffer.from('a') };
    await expect(db.insert('things', given)).rejects.toThrow('has to describe the stored document');
    expect(stored.get('things') ?? []).toHaveLength(0);
    expect(given).toStrictEqual({ value: Buffer.from('a') });
  });

  it('keeps bytes and subtype when a schema of the collections reads another form', async () => {
    const value = z
      .union([z.instanceof(Buffer), z.instanceof(Binary)])
      .transform((given) => (given instanceof Binary ? Buffer.from(given.buffer) : given));
    const subtyped = z.custom<Binary>((given) => given instanceof Binary && given.sub_type === 5);
    const { driver, collections: stored } = bsonCollections();
    await using db = await openCollections(
      driver,
      {},
      {
        database: 'app',
        collections: { things: z.object({ value, kept: subtyped }) },
        signal: signal(),
      },
    );
    const given = { value: Buffer.from('a'), kept: new Binary(Buffer.from('b'), 5) };
    await db.insert('things', given);
    expect(stored.get('things')).toMatchObject([
      { value: new Binary(Buffer.from('a')), kept: given.kept },
    ]);
  });

  it('inserts a document whose schema refuses the written bytes beside an _id', async () => {
    const { driver, collections } = bsonDocuments();
    const things = z.union([
      z.strictObject({ value: z.instanceof(Buffer) }),
      z.object({ _id: z.string(), value: z.instanceof(Binary) }),
    ]);
    await using db = await documentClient(driver, {}, { database: 'app', collections: { things } });
    const inserted = await db.insert('things', { value: Buffer.from('a') });
    expect(inserted).toStrictEqual({ _id: 'id-1', value: new Binary(Buffer.from('a')) });
    expect(await db.find('things')).toStrictEqual([inserted]);
    expect(collections.get('things')).toHaveLength(1);
  });

  it('validates the stored form again only when it differs from what was validated', async () => {
    let validations = 0;
    const things = z.object({ n: z.number().refine(() => (validations += 1) > 0) });
    const { driver } = bsonCollections();
    await using db = await openCollections(
      driver,
      {},
      { database: 'app', collections: { things }, signal: signal() },
    );
    await db.insert('things', { n: 1 });
    // Two before the write, one for the stored document it gives back.
    expect(validations).toBe(3);
  });

  it('prepares nothing without a schema', async () => {
    const driver = preparing(() => {
      throw new Error('prepared');
    });
    await using db = await documentClient(driver, {}, { database: 'app' });
    await expect(db.insert('things', { value: 1 })).resolves.toMatchObject({ value: 1 });
  });
});

const options = { outputs: {}, database: 'app', prefix: 'conf_' };
const sharing = preparing((document) => ({ document, stored: document }));
const sharingDeep = preparing((document) => {
  const written: Document = { ...document, _id: 'a' };
  // A new `nested` that still holds the same list.
  const nested = Object.assign({}, written['nested']);
  return { document: written, stored: { ...written, nested } };
});
/** Shows an `_id` that only `insert` gives to the document it writes. */
const late: DocumentDriver = {
  async connect(outputs, settings) {
    const connection = await memoryDocumentDriver().driver.connect(outputs, settings);
    return {
      ...connection,
      prepare: (document) => ({
        document: { ...document },
        stored: { ...structuredClone(document), _id: '1' },
      }),
    };
  },
};
const diverging = preparing((document) => ({
  document: { ...document, _id: 'written' },
  stored: { ...structuredClone(document), _id: 'viewed' },
}));

function storedCheck(checks: readonly DocumentConformanceCheck[]) {
  const found = checks.find(({ name }) => name.startsWith('gives the stored form'));
  if (!found) throw new Error('The suite has no check of the stored form');
  return found;
}

describe('the conformance of a stored form', () => {
  it('passes a driver whose form is what it reads', async () => {
    await storedCheck(runDocumentDriverConformance(bsonDocuments().driver, options)).run();
    await storedCheck(runCollectionDriverConformance(bsonCollections().driver, options)).run();
  });

  it('fails a driver whose view shares what it will write', async () => {
    const check = storedCheck(runDocumentDriverConformance(sharing, options));
    await expect(check.run()).rejects.toThrow('shares a value');
  });

  it('fails a driver whose view shares a value deeper down', async () => {
    const check = storedCheck(runDocumentDriverConformance(sharingDeep, options));
    await expect(check.run()).rejects.toThrow('shares a value');
  });

  it('fails a driver that leaves the _id for insert to give', async () => {
    const check = storedCheck(runDocumentDriverConformance(late, options));
    await expect(check.run()).rejects.toThrow('_id already assigned');
  });

  it('fails a driver that writes under another _id than it showed', async () => {
    const check = storedCheck(runDocumentDriverConformance(diverging, options));
    await expect(check.run()).rejects.toThrow('viewed');
  });
});

/** A collection driver whose form of a document boxes its `value`. */
function boxing() {
  const memory = memoryCollections(true, true);
  const driver: CollectionDriver = {
    identity: true,
    ordered: true,
    async connect(outputs, settings) {
      const connection = await memory.driver.connect(outputs, settings);
      return {
        ...connection,
        stored(document) {
          const value: unknown = Object(document['value']);
          return structuredClone({ ...document, value });
        },
      };
    },
  };
  return { driver, collections: memory.collections };
}

describe('a stored form that boxes a primitive', () => {
  it.each([1, 'a', true, 1n])('is given to the schema as a whole value: %s', async (value) => {
    const { driver, collections: stored } = boxing();
    const things = z.custom<Record<string, unknown>>();
    await using db = await openCollections(
      driver,
      {},
      { database: 'app', collections: { things }, signal: signal() },
    );
    await db.insert('things', { _id: 'a', value });
    expect(stored.get('things')).toStrictEqual([{ _id: 'a', value }]);
  });

  it('is copied with its class and its fields, sharing none of them', () => {
    class Labelled extends Number {}
    const given = Object.assign(new Labelled(1), { tags: ['a'] });
    const copy = isolated(given);
    if (!(copy instanceof Labelled && 'tags' in copy && Array.isArray(copy.tags)))
      throw new Error('Not a copy of its class');
    expect(copy.valueOf()).toBe(1);
    copy.tags.push('b');
    expect(given.tags).toStrictEqual(['a']);
  });
});
