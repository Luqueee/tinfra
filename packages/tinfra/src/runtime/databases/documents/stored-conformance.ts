import { deepStrictEqual, ok } from 'node:assert/strict';
import type { CollectionConnection, DocumentConnection } from './driver';

/** What `prepare` shows is what a read gives after inserting its document, and nothing before. */
async function preparesWhatItReads(connection: DocumentConnection, collection: string) {
  const given = { nested: { list: [1, null] }, gone: undefined };
  const before = structuredClone(given);
  const prepared = connection.prepare?.(given);
  if (!prepared) return;
  const { document, stored } = prepared;
  ok(
    stored['nested'] !== given.nested && stored['nested'] !== document['nested'],
    'The stored view shares a value with what will be written',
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
  ok(form['nested'] !== given.nested, 'stored() shares a value with the document it was given');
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
