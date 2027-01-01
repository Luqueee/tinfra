import type {
  Collection,
  Db,
  Document as BsonDocument,
  MongoClient,
  MongoClientOptions,
  ObjectId as BsonObjectId,
} from 'mongodb';
import type {
  Document,
  DocumentConnection,
  DocumentDriver,
  DocumentFilter,
} from '../../../runtime/databases';
import { refused } from './errors';
import { loadMongo } from './loader';

/**
 * The MongoDB identity. Its own name, so that a project that emits declarations can write it without
 * depending on `bson`: strict package layouts do not let it name a dependency of Tinfra.
 */
export interface ObjectId extends BsonObjectId {}

type Mongo = Awaited<ReturnType<typeof loadMongo>>;

/** Opens the client, waiting no longer than the server selection allows and never past the signal. */
async function open(
  url: string,
  signal: AbortSignal,
  options?: MongoClientOptions,
): Promise<MongoClient> {
  const { MongoClient: Client } = await loadMongo();
  const client = new Client(url, {
    serverSelectionTimeoutMS: 5000,
    appName: 'tinfra',
    ...options,
  });
  const cancelled = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
  );
  try {
    signal.throwIfAborted();
    await Promise.race([client.connect(), cancelled]);
    // A reachable port is not an authenticated server: fail now, with no credentials in the message.
    await client.db('admin').command({ ping: 1 });
    return client;
  } catch {
    await client.close().catch(() => undefined);
    throw refused();
  }
}

/** `document` through the codec of `db`, as a read would give it: BSON has its own forms. */
const decoded = ({ BSON }: Mongo, { bsonOptions }: Db, document: Document): BsonDocument =>
  BSON.deserialize(BSON.serialize(document, bsonOptions), bsonOptions);

/** Equality that an array holding the value does not meet, as a comparison of documents would not. */
const exactly = (filter: DocumentFilter<ObjectId>): BsonDocument =>
  Object.fromEntries(
    Object.entries(filter).map(([field, value]) => [
      field,
      { $eq: value, $not: { $type: 'array' } },
    ]),
  );

function identityConnection(
  mongo: Mongo,
  client: MongoClient,
  database: string,
): DocumentConnection<ObjectId> {
  const collection = (name: string): Collection => client.db(database).collection(name);
  let closing: Promise<void> | undefined;
  return {
    identifies: (value): value is ObjectId => value instanceof mongo.ObjectId,
    newIdentity: () => new mongo.ObjectId(),
    async find(name, filter, limit) {
      const cursor = collection(name).find(exactly(filter)).sort({ _id: 1 });
      return (limit === undefined ? cursor : cursor.limit(limit)).toArray();
    },
    async count(name, filter) {
      // `useBigInt64` is for documents: a count that comes as an Int64 stays a number.
      return collection(name).countDocuments(exactly(filter), { useBigInt64: false });
    },
    async insert(name, document) {
      const written: BsonDocument = { ...document };
      await collection(name).insertOne(written);
      // Read back: BSON leaves out `undefined` and has its own forms of some values.
      const identity: unknown = written['_id'];
      const same: BsonDocument = { _id: identity };
      const stored = await collection(name).findOne(same);
      if (!stored) throw new Error(`Insert into ${name} returned no document`);
      return stored;
    },
    stored: (document) => decoded(mongo, client.db(database), document),
    async [Symbol.asyncDispose]() {
      // Every caller waits for the one close; only the first hears of its failure.
      if (closing) return closing.catch(() => undefined);
      closing = client.close();
      await closing;
    },
  };
}

/**
 * The document driver of MongoDB, with exact identity: an `ObjectId` stays one, and a string spelled
 * the same is another identity. `int64` is read as `bigint`, and an `undefined` field is not stored.
 * Loads the `mongodb` library on use.
 *
 * @example
 * ```ts
 * await using client = await drivers.documentClient(
 *   drivers.mongo,
 *   { url: 'mongodb://127.0.0.1:27017' },
 *   { database: 'app', signal: AbortSignal.timeout(10_000) },
 * );
 * ```
 */
export const mongoDriver: DocumentDriver<ObjectId, true, true> = {
  identity: true,
  ordered: true,
  async connect(outputs, { database, signal }) {
    const mongo = await loadMongo();
    const client = await open(outputs['url'] ?? '', signal, {
      ignoreUndefined: true,
      useBigInt64: true,
    });
    return identityConnection(mongo, client, database);
  },
};
