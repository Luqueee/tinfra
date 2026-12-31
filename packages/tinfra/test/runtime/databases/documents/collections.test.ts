import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { openCollections } from '../../../../src/runtime/databases/documents/collections';
import { runCollectionDriverConformance } from '../../../../src/runtime/databases/documents/conformance';
import type { CollectionDriver } from '../../../../src/runtime/databases/documents/driver';
import { MemoryId, generating, memoryCollections } from './memory-collections';
import { misuse } from '../support';

const users = z.object({
  name: z.string().trim(),
  age: z.number(),
  at: z.coerce.date().optional(),
  nickname: z.string().nullable().default(null),
});

const signal = () => new AbortController().signal;

const open = async <C extends Record<string, z.ZodType>>(collections: C) => {
  const memory = memoryCollections(true, true);
  const db = await openCollections(
    memory.driver,
    {},
    {
      database: 'app',
      collections,
      signal: signal(),
    },
  );
  return { ...memory, db };
};

const plain = async () => {
  const memory = memoryCollections(true, true);
  const db = await openCollections(memory.driver, {}, { database: 'app', signal: signal() });
  return { ...memory, db };
};

const options = { outputs: {}, database: 'app', prefix: 'conf_' };
let numbered = 0;

const drivers: [string, CollectionDriver][] = [
  ['identities of its own', memoryCollections(true, true).driver],
  ['generated strings', generating(() => randomUUID())],
  ['generated numbers', generating(() => (numbered += 1))],
];

describe.each(drivers)('the collection port with %s', (_kind, driver) => {
  for (const check of runCollectionDriverConformance(driver, options))
    it(check.name, () => check.run());
});

describe('reading collections', () => {
  it('stores the output of the schema and reads it back with its generated _id', async () => {
    const { db } = await open({ users });
    await using _ = db;
    const ana = await db.insert('users', { name: ' Ana ', age: 31, at: new Date(5) });
    expect(ana).toStrictEqual({
      name: 'Ana',
      age: 31,
      at: new Date(5),
      nickname: null,
      _id: new MemoryId('id-0001'),
    });
    expect(await db.get('users', ana['_id'])).toStrictEqual(ana);
    expect(await db.one('users', { name: 'Ana' })).toStrictEqual(ana);
    expect(await db.first('users', { nickname: null })).toStrictEqual(ana);
    expect(await db.find('users')).toStrictEqual([ana]);
    expect(await db.count('users', { age: 31 })).toBe(1);
  });

  it('never takes a string for an identity spelled the same', async () => {
    const { db } = await plain();
    await using _ = db;
    const generated = await db.insert('mixed', { kind: 'generated' });
    const spelled = await db.insert('mixed', { _id: String(generated['_id']), kind: 'spelled' });
    expect(await db.get('mixed', generated['_id'])).toStrictEqual(generated);
    expect(await db.get('mixed', String(generated['_id']))).toStrictEqual(spelled);
    expect(await db.get('mixed', 'missing')).toBeUndefined();
  });

  it('keeps a boolean identity, apart from the string that spells it', async () => {
    const { db } = await plain();
    await using _ = db;
    const off = await db.insert('flags', { _id: false, kind: 'boolean' });
    const text = await db.insert('flags', { _id: 'false', kind: 'text' });
    expect(await db.get('flags', false)).toStrictEqual(off);
    expect(await db.get('flags', 'false')).toStrictEqual(text);
    expect(await db.get('flags', true)).toBeUndefined();
    expect(await db.count('flags', { _id: false })).toBe(1);
  });

  it('keeps an identity the caller gave, which a schema that declares _id restricts', async () => {
    const { db, log } = await open({ bots: z.object({ _id: z.string(), name: z.string() }) });
    await using _ = db;
    expect(await db.insert('bots', { _id: 'bot-1', name: 'a' })).toStrictEqual({
      _id: 'bot-1',
      name: 'a',
    });
    await expect(misuse(db, 'insert', 'bots', { name: 'b' })).rejects.toThrow('at _id');
    await expect(
      misuse(db, 'insert', 'bots', { _id: new MemoryId('x'), name: 'b' }),
    ).rejects.toThrow('at _id');
    expect(log.inserts).toBe(1);
  });

  it('tells absence from multiplicity without naming a value', async () => {
    const { db } = await plain();
    await using _ = db;
    const none = db.one('things', { name: 'secret' });
    await expect(none).rejects.toMatchObject({ code: 'no_match' });
    await expect(none).rejects.toThrow('No document of things matches the filter on name');
    await expect(none).rejects.not.toThrow('secret');
    await db.insert('things', { name: 'a' });
    await db.insert('things', { name: 'a' });
    await expect(db.one('things', { name: 'a' })).rejects.toMatchObject({
      code: 'multiple_matches',
    });
  });
});

describe('writing and validating documents', () => {
  it.each([
    ['adds one on every validation', z.object({ n: z.number().transform((n) => n + 1) }), { n: 1 }],
    ['turns a number into text', z.object({ n: z.number().transform(String) }), { n: 1 }],
    ['rejects its own stored form', z.strictObject({ n: z.number() }), { n: 1 }],
    [
      'changes the identity',
      z.object({ _id: z.string().transform((id) => `${id}!`), n: z.number() }),
      { _id: 'a', n: 1 },
    ],
  ])('writes nothing when a schema %s', async (_name, schema, document) => {
    const { db, log } = await open({ things: schema });
    await using _ = db;
    await expect(misuse(db, 'insert', 'things', document)).rejects.toThrow(/schema of things/);
    expect(log.inserts).toBe(0);
  });

  it('writes nothing when a declared optional _id refuses the identity the driver generates', async () => {
    const notes = z.object({ _id: z.string().optional(), n: z.number() });
    const { db, log } = await open({ notes });
    await using _ = db;
    await expect(db.insert('notes', { n: 1 })).rejects.toThrow('has to describe the stored');
    expect(log.inserts).toBe(0);
    expect(await db.insert('notes', { _id: 'a', n: 1 })).toStrictEqual({ _id: 'a', n: 1 });
  });

  it('validates twice before a write and once for each read, stripping what it does not know', async () => {
    let validations = 0;
    const counted = z.object({
      n: z.number().refine(() => (validations += 1) > 0),
    });
    const { db, collections } = await open({ things: counted });
    await using _ = db;
    const given = { n: 1, extra: 'x' };
    const stored = await db.insert('things', given);
    // Two before the write, one for the stored document it gives back.
    expect(validations).toBe(3);
    expect(given).toStrictEqual({ n: 1, extra: 'x' });
    expect(collections.get('things')).toStrictEqual([{ n: 1, _id: stored['_id'] }]);
    await db.find('things');
    expect(validations).toBe(4);
  });

  it('fails a read of a document that does not match, with its place and no value', async () => {
    const { db, collections } = await open({ users });
    await using _ = db;
    collections.set('users', [{ _id: '1', name: 'Ana', age: 'secret' }]);
    const read = db.get('users', '1');
    await expect(read).rejects.toThrow('A document of users does not match its schema at age');
    await expect(read).rejects.not.toThrow('secret');
  });
});

describe('collection clients', () => {
  it.each([
    ['find', 'ghosts'],
    ['insert', 'ghosts', {}],
    ['find', 'users', { $where: 'true' }],
    ['find', 'users', { 'a.b': 1 }],
    ['find', 'users', { '': 1 }],
    ['find', 'users', { name: { $ne: '' } }],
    ['find', 'users', { name: ['a'] }],
    ['find', 'users', { _id: { $ne: false } }],
    ['find', 'users', { name: undefined }],
    ['count', 'users', new Map([['name', 'a']])],
    ['one', 'users', []],
    ['get', 'users', { $gt: '' }],
    ['get', 'users', null],
    ['get', 'users', undefined],
    ['insert', 'users', { $set: {} }],
    ['insert', 'users', []],
    ['insert', 'users', { name: 'a', age: 1, _id: { $gt: '' } }],
  ])('refuses %s %s %o before the driver', async (operation, ...args) => {
    const { db, log } = await open({ users });
    await using _ = db;
    await expect(misuse(db, operation, ...args)).rejects.toThrow();
    expect(log).toStrictEqual({ closes: 0, finds: 0, inserts: 0 });
  });

  it('offers get and first only to a driver that can keep them', async () => {
    for (const [identity, ordered] of [
      [false, true],
      [true, false],
    ] as const) {
      const { driver } = memoryCollections(identity, ordered);
      await using db = await openCollections(driver, {}, { database: 'app', signal: signal() });
      expect('get' in db).toBe(identity);
      expect('first' in db).toBe(ordered);
    }
  });

  it('closes once, refuses afterwards, and cancels with the reason', async () => {
    const closed = await plain();
    await closed.db[Symbol.asyncDispose]();
    await closed.db[Symbol.asyncDispose]();
    expect(closed.log.closes).toBe(1);
    await expect(closed.db.count('a')).rejects.toThrow('The database client is closed');
    const controller = new AbortController();
    const memory = memoryCollections(true, true);
    await using db = await openCollections(
      memory.driver,
      {},
      {
        database: 'app',
        signal: controller.signal,
      },
    );
    controller.abort(new Error('the test timed out'));
    await expect(db.count('a')).rejects.toThrow('the test timed out');
    await expect.poll(() => memory.log.closes).toBe(1);
  });
});
