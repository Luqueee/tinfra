import { deepStrictEqual, ok } from 'node:assert/strict';
import type { DocumentConnection } from './driver';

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

/** What `stored` gives, when the connection has it, is what a read gives, and writes nothing. */
async function givesStoredForm(connection: DocumentConnection, collection: string) {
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

type Use = (connection: DocumentConnection, collection: string) => Promise<void>;

/** The check of `stored`, on a connection and an unused collection that `connected` gives. */
export const storedFormCheck = (connected: (use: Use) => Promise<void>) => ({
  name: 'gives the stored form of a document, when it can, without writing it',
  run: () => connected(givesStoredForm),
});
