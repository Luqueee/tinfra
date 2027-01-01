import { BSON } from 'mongodb';
import type { z } from 'zod';
import { documentClient } from '../../../../src/runtime/databases/documents/collections';
import type { Document, DocumentDriver } from '../../../../src/runtime/databases/documents/driver';
import { memoryCollections } from './memory-collections';

/** What MongoDB's codec makes of a document; its identity stays as it is. */
const codec = ({ _id, ...document }: Document, options: BSON.SerializeOptions = {}): Document => ({
  ...BSON.deserialize(BSON.serialize(document, options), {
    useBigInt64: options.ignoreUndefined === true,
  }),
  ...(_id === undefined ? {} : { _id }),
});

const collectionForm = (document: Document) => codec(document, { ignoreUndefined: true });

/** The collections over memory, with the codec options their MongoDB driver connects with. */
export function bsonCollections() {
  const memory = memoryCollections(true, true);
  const driver: DocumentDriver = {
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

/** A client of the one collection `things` over BSON, and what its server keeps. */
export async function bsonThings(things: z.ZodType, driver?: ReturnType<typeof bsonCollections>) {
  const { driver: server, collections } = driver ?? bsonCollections();
  const db = await documentClient(
    server,
    {},
    {
      database: 'app',
      collections: { things },
      signal: new AbortController().signal,
    },
  );
  return { db, rows: () => collections.get('things') ?? [] };
}
