import { BSON, Binary, Decimal128, Int32, Long, ObjectId, Timestamp, UUID } from 'mongodb';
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
import { misuse } from '../support';
import { memoryCollections } from './memory-collections';
import { memoryDocumentDriver } from './memory-driver';

class Point {
  x = 1;
}

/** What MongoDB's codec makes of a document; the identity is left to the memory driver. */
const codec = ({ _id, ...document }: Document, options: BSON.SerializeOptions = {}): Document => ({
  ...BSON.deserialize(BSON.serialize(document, options), {
    useBigInt64: options.ignoreUndefined === true,
  }),
  ...(_id === undefined ? {} : { _id }),
});

const collectionForm = (document: Document) => codec(document, { ignoreUndefined: true });

/** The collections over memory, with the codec options their MongoDB driver connects with. */
function bsonCollections() {
  const memory = memoryCollections(true, true);
  const driver: CollectionDriver = {
    identity: true,
    ordered: true,
    async connect(outputs, options) {
      const connection = await memory.driver.connect(outputs, options);
      return {
        ...connection,
        stored: collectionForm,
        // A read-back shares nothing with what is kept, as one from a server.
        insert: async (name, document) =>
          collectionForm(await connection.insert(name, collectionForm(document))),
      };
    },
  };
  return { ...memory, driver };
}

/** The same for the document client, whose driver keeps the defaults of the codec. */
function bsonDocuments() {
  const memory = memoryDocumentDriver();
  let identities = 0;
  const driver: DocumentDriver = {
    async connect(outputs, options) {
      const connection = await memory.driver.connect(outputs, options);
      return {
        ...connection,
        prepare(given) {
          const document = { ...given, _id: given['_id'] ?? `id-${(identities += 1)}` };
          return { document, stored: codec(document) };
        },
        async insert(name, document) {
          const { _id } = await connection.insert(name, codec(document));
          return { ...document, _id };
        },
      };
    },
  };
  return { ...memory, driver };
}

/** A driver over memory whose `prepare` is the one given. */
const preparing = (
  prepare: NonNullable<Awaited<ReturnType<DocumentDriver['connect']>>['prepare']>,
): DocumentDriver => ({
  async connect(outputs, settings) {
    const connection = await memoryDocumentDriver().driver.connect(outputs, settings);
    return { ...connection, prepare };
  },
});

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

  it('writes the original bytes when the schema writes into the view it validates', async () => {
    let views = 0;
    const scribbling = z.custom<Buffer | Binary>().superRefine((given) => {
      if (!(given instanceof Binary)) return;
      views += 1;
      given.buffer.fill(0);
    });
    const { db, rows } = await open(scribbling);
    await using _ = db;
    await misuse(db, 'insert', 'things', { value: Buffer.from('a') });
    expect(views).toBeGreaterThan(0);
    expect(rows()).toMatchObject([{ value: new Binary(Buffer.from('a')) }]);
  });
});

describe('the stored form and the schema', () => {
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

  it('keeps what a schema writes into the stored view away from the document it writes', async () => {
    const { driver, collections } = bsonDocuments();
    const things = z.custom<{ list: number[] }>().superRefine((given) => {
      given.list.push(1);
    });
    await using db = await documentClient(driver, {}, { database: 'app', collections: { things } });
    const inserted = await db.insert('things', { list: [] });
    // Only the validation of the input, which gets the document of the caller, wrote into it.
    expect(collections.get('things')).toStrictEqual([{ _id: 'id-1', list: [1] }]);
    expect(await db.find('things')).toStrictEqual([inserted]);
  });

  it('gives what a read gives, also when the stored view equals what was validated', async () => {
    let validations = 0;
    const things = z.object({
      _id: z.string(),
      name: z.string().transform((name) => ((validations += 1), `${name}!`)),
    });
    const { driver } = bsonDocuments();
    await using db = await documentClient(driver, {}, { database: 'app', collections: { things } });
    const inserted = await db.insert('things', { _id: 'a', name: 'a' });
    // One of the input and one of the stored view, as before: nothing is validated after the write.
    expect(validations).toBe(2);
    expect(await db.find('things')).toStrictEqual([inserted]);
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

  it('fails a driver that writes under another _id than it showed', async () => {
    const check = storedCheck(runDocumentDriverConformance(diverging, options));
    await expect(check.run()).rejects.toThrow('viewed');
  });
});
