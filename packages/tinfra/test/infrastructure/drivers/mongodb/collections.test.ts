import { execFileSync } from 'node:child_process';
import { Binary, MongoClient, ObjectId, UUID } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { documentClient } from '../../../../src/runtime/databases/documents/client';
import { openCollections } from '../../../../src/runtime/databases/documents/collections';
import { runCollectionDriverConformance } from '../../../../src/runtime/databases/documents/conformance';
import {
  mongoCollections,
  mongoDriver,
} from '../../../../src/infrastructure/drivers/mongodb/driver';
import { reversingOnServer } from '../../../runtime/databases/documents/isolation/reordering';
import { misuse } from '../../../runtime/databases/support';

/** The collection driver against a real MongoDB with a root user, so it needs Docker. */
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const signal = () => new AbortController().signal;
const outputs: Record<string, string> = {};
let container = '';

async function ready(url: string) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const client = new MongoClient(url, { serverSelectionTimeoutMS: 1000 });
    try {
      await client.connect();
      await client.db('admin').command({ ping: 1 });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    } finally {
      await client.close().catch(() => undefined);
    }
  }
  throw new Error('The server did not become ready');
}

beforeAll(async () => {
  container = docker(
    'run',
    '-d',
    '--rm',
    '-p',
    '127.0.0.1::27017',
    '-e',
    'MONGO_INITDB_ROOT_USERNAME=root',
    '-e',
    'MONGO_INITDB_ROOT_PASSWORD=s3cret',
    'mongo:7',
  );
  const address = docker('port', container, '27017/tcp').split('\n')[0] ?? '';
  outputs['url'] = `mongodb://root:s3cret@${address}/?authSource=admin`;
  await ready(outputs['url']);
}, 120_000);
afterAll(() => {
  if (container) docker('rm', '-f', '-v', container);
});

/** Registers the tests of the stored form on the server of this file. */
function storedForms() {
  it('refuses before writing a schema of Buffer, which the server reads back as Binary', async () => {
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_forms',
      collections: { things: z.object({ bytes: z.instanceof(Buffer) }) },
      signal: signal(),
    });
    await expect(db.insert('things', { bytes: Buffer.from('a') })).rejects.toThrow(
      'has to describe the stored document',
    );
    expect(await db.count('things')).toBe(0);
  });

  it('keeps every Binary subtype and UUID, also for a schema that takes either form', async () => {
    const things = z.object({
      binaries: z.array(z.instanceof(Binary)),
      id: z.instanceof(UUID),
      either: z.union([z.instanceof(Buffer), z.instanceof(Binary)]),
    });
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_subtypes',
      collections: { things },
      signal: signal(),
    });
    const binaries = [0, 2, 5, 128].map((subtype) => new Binary(Buffer.from('a'), subtype));
    const id = new UUID();
    const stored = await db.insert('things', { binaries, id, either: Buffer.from('b') });
    expect(await db.find('things')).toStrictEqual([stored]);
    expect(await db.count('things')).toBe(1);
    expect(stored.binaries).toStrictEqual(binaries);
    expect(stored.id).toStrictEqual(id);
    expect(stored.either).toStrictEqual(new Binary(Buffer.from('b')));
  });
}

/** A transform that only shows itself on the stored form, and one that turns nested keys around. */
const unstable: [string, z.ZodType, Record<string, unknown>][] = [
  [
    'counts up on the Binary it reads back',
    z
      .custom<{ n: number; blob: unknown }>()
      .transform((v) => (v.blob instanceof Binary ? { ...v, n: v.n + 1 } : v)),
    { n: 1, blob: Buffer.from('a') },
  ],
  [
    'turns the keys of a nested document around',
    z
      .custom<{ nested: object }>()
      .transform((v) => ({ nested: Object.fromEntries(Object.entries(v.nested).toReversed()) })),
    { nested: { a: 1, b: 2 } },
  ],
];

/** Registers the tests of schemas that would not read what they stored. */
function unstableSchemas() {
  it.each(unstable)(
    'writes nothing, through either client, for a schema that %s',
    async (_name, things, document) => {
      const database = `tinfra_unstable_${new ObjectId().toHexString()}`;
      const options = { database, collections: { things }, signal: signal() };
      await using db = await openCollections(mongoCollections, outputs, options);
      await using client = await documentClient(mongoDriver, outputs, options);
      for (const insert of [db, client])
        await expect(
          Promise.resolve(misuse(insert, 'insert', 'things', { ...document })),
        ).rejects.toThrow('has to describe the stored document');
      expect(await db.count('things')).toBe(0);
    },
  );

  it.each(reversingOnServer)('writes nothing for a schema that %s', async (_name, things, made) => {
    const database = `tinfra_held_${new ObjectId().toHexString()}`;
    await using db = await openCollections(mongoCollections, outputs, {
      database,
      collections: { things },
      signal: signal(),
    });
    await expect(Promise.resolve(misuse(db, 'insert', 'things', made()))).rejects.toThrow(
      'has to describe the stored document',
    );
    expect(await db.count('things')).toBe(0);
  });

  it('keeps the nested order it was given, so an equal document filter matches', async () => {
    const things = z.object({ nested: z.object({ a: z.number(), b: z.number() }) });
    const database = 'tinfra_nested_order';
    await using db = await openCollections(mongoCollections, outputs, {
      database,
      collections: { things },
      signal: signal(),
    });
    const returned = await db.insert('things', { nested: { b: 2, a: 1 } });
    const raw = new MongoClient(outputs['url'] ?? '');
    try {
      const stored = raw.db(database).collection('things');
      expect(await stored.countDocuments({ nested: returned.nested })).toBe(1);
      expect(await stored.countDocuments({ nested: { b: 2, a: 1 } })).toBe(0);
    } finally {
      await raw.close();
    }
  });
}

describe('MongoDB collections with exact identity', () => {
  for (const check of runCollectionDriverConformance(mongoCollections, {
    outputs,
    database: 'tinfra_conf',
    prefix: 'exact_',
  }))
    it(check.name, () => check.run());

  it('keeps an ObjectId one, and a string with its spelling another document', async () => {
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_rows',
      signal: signal(),
    });
    const generated = await db.insert('mixed', { kind: 'generated' });
    expect(generated['_id']).toBeInstanceOf(ObjectId);
    const hex = String(generated['_id']);
    const spelled = await db.insert('mixed', { _id: hex, kind: 'spelled' });
    expect(await db.get('mixed', generated['_id'])).toStrictEqual(generated);
    expect(await db.get('mixed', new ObjectId(hex))).toStrictEqual(generated);
    expect(await db.get('mixed', hex)).toStrictEqual(spelled);
    expect(await db.count('mixed', { _id: hex })).toBe(1);
    expect((await db.find('mixed')).map((item) => item['kind'])).toEqual(['spelled', 'generated']);
  });

  it('keeps a boolean identity, and takes no operator for one', async () => {
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_rows',
      signal: signal(),
    });
    const off = await db.insert('flags', { _id: false, kind: 'boolean' });
    await db.insert('flags', { _id: 'false', kind: 'text' });
    expect(off).toStrictEqual({ _id: false, kind: 'boolean' });
    expect(await db.get('flags', false)).toStrictEqual(off);
    expect(await db.get('flags', true)).toBeUndefined();
    expect(await db.count('flags', { _id: false })).toBe(1);
    await expect(misuse(db, 'get', 'flags', { $ne: null })).rejects.toThrow('must be');
    await expect(misuse(db, 'count', 'flags', { _id: { $ne: null } })).rejects.toThrow('must be');
    await expect(misuse(db, 'insert', 'flags', { _id: { $gt: '' } })).rejects.toThrow('_id');
  });

  it('validates what is written and read, keeping dates, bigint and the _id a schema omits', async () => {
    const things = z.object({
      name: z.string().trim(),
      at: z.date(),
      big: z.bigint(),
      note: z.string().optional(),
      tags: z.array(z.string()),
    });
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_rows',
      collections: { things },
      signal: signal(),
    });
    const at = new Date('2024-02-29T23:59:59.123Z');
    const stored = await db.insert('things', {
      name: ' a ',
      at,
      big: 9_223_372_036_854_775_807n,
      note: undefined,
      tags: ['x'],
    });
    expect(stored).toStrictEqual({
      name: 'a',
      at,
      big: 9_223_372_036_854_775_807n,
      tags: ['x'],
      _id: stored['_id'],
    });
    expect(stored['_id']).toBeInstanceOf(ObjectId);
    expect(await db.get('things', stored['_id'])).toStrictEqual(stored);
    expect(await db.one('things', { name: 'a', _id: stored['_id'] })).toStrictEqual(stored);
    expect(await db.count('things', { name: 'zz' })).toBe(0);
  });

  describe('what a read would give back', () => {
    storedForms();
    unstableSchemas();
  });

  it('cancels and closes', async () => {
    const controller = new AbortController();
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_rows',
      signal: controller.signal,
    });
    controller.abort(new Error('the test timed out'));
    await expect(db.count('things')).rejects.toThrow('the test timed out');
  });
});
