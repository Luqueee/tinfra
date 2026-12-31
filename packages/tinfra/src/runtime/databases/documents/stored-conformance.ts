import { deepStrictEqual, ok } from 'node:assert/strict';
import type { CollectionConnection, DocumentConnection } from './driver';

function objectsOf(value: unknown, found = new Set<object>()): Set<object> {
  if (typeof value !== 'object' || value === null || found.has(value)) return found;
  found.add(value);
  for (const item of Object.values(value)) objectsOf(item, found);
  return found;
}

/** No object of `view`, however deep, is one of the others. */
function sharesNothing(view: unknown, others: readonly unknown[], message: string) {
  const taken = new Set(others.flatMap((other) => [...objectsOf(other)]));
  ok(
    [...objectsOf(view)].every((value) => !taken.has(value)),
    message,
  );
}

/** What `prepare` shows is what a read gives after inserting its document, and nothing before. */
async function preparesWhatItReads(connection: DocumentConnection, collection: string) {
  const given = { nested: { list: [1, null] }, gone: undefined };
  const before = structuredClone(given);
  const prepared = connection.prepare?.(given);
  if (!prepared) return;
  const { document, stored } = prepared;
  sharesNothing(
    stored,
    [given, document],
    'The stored view shares a value with what will be written',
  );
  ok(
    document['_id'] !== undefined,
    'insert has to be given a document with its _id already assigned',
  );
  deepStrictEqual(given, before);
  deepStrictEqual(await connection.count(collection, {}), 0);
  await connection.insert(collection, document);
  deepStrictEqual(await connection.find(collection, {}, undefined), [stored]);
}

/** What `stored` gives, when the connection has it, is what a read gives, and writes nothing. */
async function givesStoredForm(connection: CollectionConnection, collection: string) {
  const given = { _id: 'bot-2', at: new Date(1), nested: { list: [1, null] }, gone: undefined };
  const before = structuredClone(given);
  const form = connection.stored?.(given);
  if (!form) return;
  sharesNothing(form, [given], 'stored() shares a value with the document it was given');
  deepStrictEqual(given, before);
  deepStrictEqual(await connection.count(collection, {}), 0);
  await connection.insert(collection, given);
  deepStrictEqual(await connection.find(collection, {}, undefined), [form]);
}

const checkOf = <C>(
  use: (connection: C, collection: string) => Promise<void>,
  connected: (run: (connection: C, collection: string) => Promise<void>) => Promise<void>,
) => ({
  name: 'gives the stored form of a document, when it can, without writing it',
  run: () => connected(use),
});

type Connected<C> = Parameters<typeof checkOf<C>>[1];

/** The check of `prepare`, on a connection and an unused collection that `connected` gives. */
export const preparedCheck = (connected: Connected<DocumentConnection>) =>
  checkOf(preparesWhatItReads, connected);

/** The same check of the `stored` of a collection connection. */
export const storedFormCheck = (connected: Connected<CollectionConnection>) =>
  checkOf(givesStoredForm, connected);
