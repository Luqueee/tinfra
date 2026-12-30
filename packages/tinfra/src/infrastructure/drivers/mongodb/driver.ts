import type { Collection, Document as BsonDocument, MongoClient, ObjectId } from 'mongodb';
import type {
  Document,
  DocumentConnection,
  DocumentDriver,
  DocumentFilter,
} from '../../../runtime/databases';
import { refused } from './errors';
import { loadMongo } from './loader';

type Mongo = Awaited<ReturnType<typeof loadMongo>>;

/** Opens the client, waiting no longer than the server selection allows and never past the signal. */
async function open(url: string, signal: AbortSignal): Promise<MongoClient> {
  const { MongoClient: Client } = await loadMongo();
  const client = new Client(url, { serverSelectionTimeoutMS: 5000, appName: 'tinfra' });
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
    async [Symbol.asyncDispose]() {
      if (closed) return;
      closed = true;
      await client.close();
    },
  };
}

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
