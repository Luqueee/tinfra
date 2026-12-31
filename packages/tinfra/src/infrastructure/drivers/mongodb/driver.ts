import type {
  Collection,
  Db,
  Document as BsonDocument,
  MongoClient,
  MongoClientOptions,
  ObjectId,
} from 'mongodb';
import type {
  CollectionConnection,
  CollectionDriver,
  CollectionQuery,
  Document,
  DocumentConnection,
  DocumentDriver,
  DocumentFilter,
} from '../../../runtime/databases';
import { refused } from './errors';
import { loadMongo } from './loader';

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

/** A generated `ObjectId` is given back as its hex string; any other `_id` is left as it is. */
function plain(mongo: Mongo, document: BsonDocument): Document {
  const id: unknown = document['_id'];
  return id instanceof mongo.ObjectId ? { ...document, _id: id.toHexString() } : document;
}

/** An `_id` filter given as 24 hex characters matches the ObjectId and the string alike. */
function query(mongo: Mongo, filter: DocumentFilter): BsonDocument {
  const id = filter['_id'];
  if (typeof id !== 'string' || !/^[0-9a-f]{24}$/i.test(id)) return { ...filter };
  const { _id, ...rest } = filter;
  const ids: (string | ObjectId)[] = [id, new mongo.ObjectId(id)];
  return { ...rest, _id: { $in: ids } };
}

/** `document` through the codec of `db`, as a read would give it: BSON has its own forms. */
const decoded = ({ BSON }: Mongo, { bsonOptions }: Db, document: Document): BsonDocument =>
  BSON.deserialize(BSON.serialize(document, bsonOptions), bsonOptions);

function connection(mongo: Mongo, client: MongoClient, database: string): DocumentConnection {
  const collection = (name: string): Collection => client.db(database).collection(name);
  let closed = false;
  return {
    async find(name, filter, limit) {
      const cursor = collection(name).find(query(mongo, filter)).sort({ _id: 1 });
      const found = await (limit === undefined ? cursor : cursor.limit(limit)).toArray();
      return found.map((item) => plain(mongo, item));
    },
    count: (name, filter) => collection(name).countDocuments(query(mongo, filter)),
    async insert(name, document) {
      // `insertOne` adds `_id` to the object it is given: give it a copy.
      const stored: BsonDocument = { ...document };
      await collection(name).insertOne(stored);
      return plain(mongo, stored);
    },
    prepare(document) {
      // `insertOne` keeps an `_id` it is given: what is validated is what gets written.
      // MongoDB keeps `_id` first: validate the order that a read gives.
      const { _id, ...fields } = document;
      const written = { _id: _id ?? new mongo.ObjectId(), ...fields };
      return {
        document: written,
        stored: plain(mongo, decoded(mongo, client.db(database), written)),
      };
    },
    async [Symbol.asyncDispose]() {
      if (closed) return;
      closed = true;
      await client.close();
    },
  };
}

/** Equality that an array holding the value does not meet, as a comparison of documents would not. */
const exactly = (filter: CollectionQuery<ObjectId>): BsonDocument =>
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
): CollectionConnection<ObjectId> {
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
 * MongoDB with exact identity: an `ObjectId` stays one, and a string spelled the same is another
 * identity. `int64` is read as `bigint`, and an `undefined` field is not stored.
 */
export const mongoCollections: CollectionDriver<ObjectId, true, true> = {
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

/**
 * The document driver of MongoDB. Loads the `mongodb` library on use.
 *
 * @example
 * ```ts
 * await using client = await drivers.documentClient(drivers.mongo, { url: 'mongodb://127.0.0.1:27017' }, { database: 'app' });
 * ```
 */
export const mongoDriver: DocumentDriver = {
  async connect(outputs, { database, signal }) {
    const mongo = await loadMongo();
    return connection(mongo, await open(outputs['url'] ?? '', signal), database);
  },
};
