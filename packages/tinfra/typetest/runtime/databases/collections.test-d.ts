import { expectTypeOf } from 'vitest';
import { z } from 'zod';
import { openCollections } from '../../../src/runtime/databases/documents/collections';
import type { CollectionDriver } from '../../../src/runtime/databases/documents/driver';

declare class Id {
  private readonly hex: string;
}

declare const exact: CollectionDriver<Id, true, true>;
declare const unordered: CollectionDriver<Id, true, false>;
declare const unidentified: CollectionDriver<Id, false, true>;
declare const signal: AbortSignal;
declare const either: 'users' | 'bots';

const collections = {
  users: z.object({
    name: z.string(),
    age: z.number(),
    nickname: z.string().nullable(),
    profile: z.object({ city: z.string() }),
    born: z.date().optional(),
  }),
  bots: z.object({ _id: z.string(), name: z.string() }),
  notes: z.object({ _id: z.string().optional(), text: z.string() }),
};

const db = await openCollections(exact, {}, { database: 'app', collections, signal });
const ana = await db.insert('users', {
  name: 'Ana',
  age: 1,
  nickname: null,
  profile: { city: 'x' },
});
expectTypeOf(ana['_id']).toEqualTypeOf<Id | string | number | boolean>();
expectTypeOf(ana.profile.city).toEqualTypeOf<string>();
expectTypeOf((await db.one('bots'))['_id']).toEqualTypeOf<string>();
await db.get('users', ana['_id']);
await db.get('bots', 'bot-1');
await db.get('users', false);
await db.find('users', { _id: true });
const note = await db.one('notes');
// A declared `_id` that may be left out can be the identity the driver generated.
expectTypeOf(note['_id']).toEqualTypeOf<Id | string>();
expectTypeOf(note.text).toEqualTypeOf<string>();
// @ts-expect-error -- an operator is not an identity
await db.get('users', { $gt: '' });
await db.find('users', { name: 'Ana', age: 1, nickname: null, _id: ana['_id'] });
await db.first('users');
await db.insert('users', { _id: 'mine', name: 'a', age: 1, nickname: 'b', profile: { city: 'x' } });

// @ts-expect-error -- unknown collection
await db.find('ghosts');
// @ts-expect-error -- misspelled field
await db.find('users', { nmae: 'Ana' });
// @ts-expect-error -- wrong type
await db.count('users', { age: '1' });
// @ts-expect-error -- not nullable
await db.find('users', { name: null });
// @ts-expect-error -- a nested object does not compare
await db.find('users', { profile: { city: 'x' } });
// @ts-expect-error -- a date does not compare
await db.find('users', { born: new Date() });
// @ts-expect-error -- this collection restricts its identity to strings
await db.get('bots', ana['_id']);
// @ts-expect-error -- unknown input field
await db.insert('bots', { _id: 'b', name: 'a', nope: 1 });
// @ts-expect-error -- missing input field
await db.insert('users', { name: 'a' });
// @ts-expect-error -- the document of one collection under a name that may be another
await db.insert(either, { _id: 'b', name: 'a' });

const dynamic = await openCollections(exact, {}, { database: 'app', signal });
declare const own: Id;
const found = await dynamic.one('anything', { a: 1, b: null, c: own });
expectTypeOf(found['a']).toEqualTypeOf<unknown>();
await dynamic.insert('anything', { nested: { deep: true } });
// @ts-expect-error -- an object is not a filter value
await dynamic.find('anything', { a: {} });

const noOrder = await openCollections(unordered, {}, { database: 'app', signal });
await noOrder.get('a', 'b');
// @ts-expect-error -- a driver without order has no first
await noOrder.first('a');
const noIdentity = await openCollections(unidentified, {}, { database: 'app', signal });
await noIdentity.first('a');
// @ts-expect-error -- a driver without exact identity has no get
await noIdentity.get('a', 'b');

const erased: CollectionDriver = exact;
const unknown = await openCollections(erased, {}, { database: 'app', signal });
await unknown.find('a');
// @ts-expect-error -- the capability is not proven by this type
await unknown.get('a', 'b');
// @ts-expect-error -- the capability is not proven by this type
await unknown.first('a');
