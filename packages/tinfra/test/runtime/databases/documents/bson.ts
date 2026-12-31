import { BSON } from 'mongodb';
import type {
  CollectionDriver,
  Document,
  DocumentDriver,
} from '../../../../src/runtime/databases/documents/driver';
import { memoryCollections } from './memory-collections';
import { memoryDocumentDriver } from './memory-driver';

/** What MongoDB's codec makes of a document; the identity is left to the memory driver. */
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
export function bsonDocuments() {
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
export const preparing = (
  prepare: NonNullable<Awaited<ReturnType<DocumentDriver['connect']>>['prepare']>,
): DocumentDriver => ({
  async connect(outputs, settings) {
    const connection = await memoryDocumentDriver().driver.connect(outputs, settings);
    return { ...connection, prepare };
  },
});
