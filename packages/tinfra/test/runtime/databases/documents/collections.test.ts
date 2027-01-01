import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { documentClient } from '../../../../src/runtime/databases/documents/collections';
import { runDocumentDriverConformance } from '../../../../src/runtime/databases/documents/conformance';
import type { DocumentDriver } from '../../../../src/runtime/databases/documents/driver';
import { MemoryId, generating, memoryCollections } from './memory-collections';
import { DatabaseError } from '../../../../src/runtime/databases/relational/errors';
import { misuse } from '../support';

const users = z.object({
  name: z.string().trim(),
  age: z.number(),
  at: z.coerce.date().optional(),
  nickname: z.string().nullable().default(null),
});

const signal = () => new AbortController().signal;

/** A value no copy takes, with something in its source that no message may repeat. */
const label = () => 'secret';

/** A class that is data only. */
class Tally {
  count = 0;
}

const open = async <C extends Record<string, z.ZodType>>(collections: C) => {
  const memory = memoryCollections(true, true);
  const db = await documentClient(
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
  const db = await documentClient(memory.driver, {}, { database: 'app', signal: signal() });
  return { ...memory, db };
};

const options = { outputs: {}, database: 'app', prefix: 'conf_' };
let numbered = 0;

const drivers: [string, DocumentDriver][] = [
  ['identities of its own', memoryCollections(true, true).driver],
  ['generated strings', generating(() => randomUUID())],
  ['generated numbers', generating(() => (numbered += 1))],
];

describe.each(drivers)('the collection port with %s', (_kind, driver) => {
  for (const check of runDocumentDriverConformance(driver, options))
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
    [
      'writes into what it is given',
      z.custom<{ n: number }>().superRefine((given) => {
        given.n += 1;
      }),
      { n: 1 },
    ],
    [
      'writes into a nested part of what it is given',
      z.custom<{ tag: { n: number } }>().superRefine((given) => {
        given.tag.n += 1;
      }),
      { tag: { n: 1 } },
    ],
    [
      'writes into a date it is given',
      z.custom<{ at: Date }>().superRefine((given) => {
        given.at.setTime(given.at.getTime() + 1);
      }),
      { at: new Date(0) },
    ],
    [
      'replaces the identity of a stored document',
      z.custom<{ _id?: unknown; n: number }>().superRefine((given) => {
        if (given['_id'] !== undefined) given['_id'] = 'other';
      }),
      { n: 1 },
    ],
    [
      'writes into a set it is given',
      z.custom<{ tags: Set<string> }>().superRefine((given) => {
        given.tags.add(`tag-${given.tags.size}`);
      }),
      { tags: new Set<string>() },
    ],
    [
      'writes into a nested set',
      z.custom<{ group: { tags: Set<string> } }>().superRefine((given) => {
        given.group.tags.add(`tag-${given.group.tags.size}`);
      }),
      { group: { tags: new Set<string>() } },
    ],
    [
      'writes into an instance of a class',
      z.custom<{ tally: Tally }>().superRefine((given) => {
        given.tally.count += 1;
      }),
      { tally: new Tally() },
    ],
    [
      'writes far into a buffer',
      z.custom<{ bytes: Buffer }>().superRefine((given) => {
        given.bytes.writeUInt8(given.bytes.readUInt8(70) + 1, 70);
      }),
      { bytes: Buffer.alloc(80) },
    ],
    [
      'writes into an ObjectId',
      z.custom<{ ref: ObjectId }>().superRefine((given) => {
        given.ref.id[11] = (given.ref.id[11] ?? 0) + 1;
      }),
      { ref: new ObjectId() },
    ],
    [
      'writes into the identity',
      z.custom<{ _id?: MemoryId; n: number }>().superRefine((given) => {
        const id = given['_id'];
        if (id) Reflect.set(id, 'value', `${id.value}!`);
      }),
      { n: 1 },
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
});

describe('what a schema is given', () => {
  it('accepts a schema that trims in place, keeping the date and the generated identity', async () => {
    const notes = z.custom<{ tag: { name: string }; at: Date }>().superRefine((given) => {
      given.tag.name = given.tag.name.trim();
    });
    const { db } = await open({ notes });
    await using _ = db;
    const stored = await db.insert('notes', { tag: { name: ' a ' }, at: new Date(0) });
    expect(stored['_id']).toBeInstanceOf(MemoryId);
    expect(stored).toStrictEqual({ tag: { name: 'a' }, at: new Date(0), _id: stored['_id'] });
  });

  it('accepts instances, sets, bytes, ObjectIds and cycles that no validation writes into', async () => {
    const files = z.object({
      owner: z.instanceof(MemoryId),
      ref: z.instanceof(ObjectId),
      tally: z.instanceof(Tally),
      tags: z.set(z.string()),
      bytes: z.instanceof(Buffer),
      node: z.custom<object>(),
    });
    const { db } = await open({ files });
    await using _ = db;
    const node: { self?: object } = {};
    node.self = node;
    const given = {
      owner: new MemoryId('u-1'),
      ref: new ObjectId(),
      tally: new Tally(),
      tags: new Set(['a']),
      bytes: Buffer.alloc(80, 1),
      node,
    };
    const stored = await db.insert('files', given);
    expect(stored['_id']).toBeInstanceOf(MemoryId);
    expect(stored).toStrictEqual({ ...given, _id: stored['_id'] });
    expect(stored.ref).toBe(given.ref);
    expect(stored.tally).toBe(given.tally);
  });

  it('writes nothing it cannot copy to check, without quoting it, unless there is no schema', async () => {
    const { db, log } = await open({ things: z.custom<{ label: () => string }>() });
    await using _ = db;
    const refusal = await db.insert('things', { label }).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(DatabaseError);
    expect(String(refusal)).toContain('A document of things cannot be copied');
    expect(refusal).not.toHaveProperty('cause');
    expect(String(refusal)).not.toContain('secret');
    expect(log.inserts).toBe(0);
    const free = await plain();
    await using freed = free.db;
    await freed.insert('things', { label });
    expect(free.log.inserts).toBe(1);
  });
});

describe('writing and validating documents, once stored', () => {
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
      await using db = await documentClient(driver, {}, { database: 'app', signal: signal() });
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
    await using db = await documentClient(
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

describe('opening a collection client', () => {
  it.each(['', 'a$b', 'system.users', 1])(
    'refuses the collection name %o before the driver',
    async (name) => {
      const { db, log } = await plain();
      await using _ = db;
      await expect(misuse(db, 'count', name)).rejects.toThrow('A collection must be');
      expect(log).toStrictEqual({ closes: 0, finds: 0, inserts: 0 });
    },
  );

  it('fails to open with the message of the driver', async () => {
    const { driver } = memoryCollections(true, true);
    const refusing: typeof driver = {
      ...driver,
      connect: async () => {
        throw new Error('connection refused');
      },
    };
    await expect(
      documentClient(refusing, {}, { database: 'app', signal: signal() }),
    ).rejects.toThrow('connection refused');
  });
});
