import { isDeepStrictEqual } from 'node:util';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { Effect, Exit, Scope } from 'effect';
import type { DocumentClient, DocumentSchemas } from '../model';
import type { DatabaseFailure } from '../relational/errors';
import { DatabaseError } from '../relational/errors';
import { attempt, open, refuse, settle, step } from '../relational/open';
import { checkCollection } from './collections';
import type { Document, DocumentConnection, DocumentDriver, DocumentFilter } from './driver';
import { isolated } from './isolated';
import { unreadable } from './validation';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const checkFilter = (filter: unknown) => {
  if (filter === undefined) return Effect.void;
  if (!isRecord(filter)) return refuse('A filter must be an object');
  for (const [key, value] of Object.entries(filter)) {
    if (key.length === 0 || key.startsWith('$') || key.includes('.'))
      return refuse(`A filter compares top-level fields by equality; "${key}" is not one`);
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value))
      return refuse(`The filter value of "${key}" must be a string, number, boolean or null`);
  }
  return Effect.void;
};

const checkDocument = (document: unknown) => {
  if (!isRecord(document)) return refuse('A document must be an object');
  const operator = Object.keys(document).find((key) => key.startsWith('$'));
  return operator === undefined
    ? Effect.void
    : refuse(`A document field cannot start with "$": ${operator}`);
};

/** Runs a Standard Schema; its issues become one message that names the collection and the fields. */
async function validate(
  schema: StandardSchemaV1,
  value: unknown,
  where: string,
): Promise<Document> {
  const result = await schema['~standard'].validate(value);
  if (!result.issues) {
    if (isRecord(result.value)) return result.value;
    throw new DatabaseError({ message: `${where} must be an object after its schema` });
  }
  const issues = result.issues.map((issue) => {
    const path = issue.path
      ?.map((part) => String(typeof part === 'object' ? part.key : part))
      .join('.');
    return path ? `${path}: ${issue.message}` : issue.message;
  });
  throw new DatabaseError({ message: `${where} does not match its schema: ${issues.join('; ')}` });
}

/** The commands without the types of any schema: what the implementation works with. */
interface Plain {
  get(collection: string, filter: DocumentFilter): Promise<Document | undefined>;
  find(collection: string, filter?: DocumentFilter): Promise<readonly Document[]>;
  count(collection: string, filter?: DocumentFilter): Promise<number>;
  insert(collection: string, document: Document): Promise<Document>;
}

type Connection = Awaited<ReturnType<DocumentDriver['connect']>>;

const read = async (
  schema: StandardSchemaV1 | undefined,
  collection: string,
  found: readonly Document[],
) =>
  schema
    ? Promise.all(found.map((item) => validate(schema, item, `A document of ${collection}`)))
    : found;

/** Whether a schema answered another `_id`; one that leaves it out changes nothing. */
const changes = (id: unknown, kept: unknown) => id !== undefined && !isDeepStrictEqual(id, kept);

/**
 * Prepares a write and checks, before it, that the schema kept the `_id` and that a read gives the
 * stored document, or another form of it that would be stored the same way.
 */
const checked = (
  connection: Connection & Required<Pick<Connection, 'prepare'>>,
  schema: StandardSchemaV1,
  collection: string,
  { given, input }: { readonly given: unknown; readonly input: Document },
) =>
  Effect.gen(function* () {
    const refuseBecause = (reason: string) => Effect.fail(unreadable(collection)(reason));
    if (given !== undefined && changes(input['_id'], given))
      return yield* refuseBecause('It changes _id');
    // An `_id` the caller gave is written, also when the schema leaves it out of its output.
    const kept =
      given === undefined || input['_id'] !== undefined ? input : { ...input, _id: given };
    const { document, stored } = yield* step(() => connection.prepare(kept));
    // The schema gets a copy: what it writes into it cannot reach `stored`.
    const view = yield* attempt(() =>
      validate(schema, isolated(stored), `A document of ${collection}`),
    ).pipe(Effect.mapError(unreadable(collection)));
    if (changes(view['_id'], stored['_id'])) return yield* refuseBecause('It changes _id');
    // A schema can leave out the `_id`, and the view it gives stays without it.
    if (!isDeepStrictEqual({ ...view, _id: stored['_id'] }, stored)) {
      // Another form of the same document, as `Buffer` for `Binary`, has to be stored the same.
      const again = yield* step(() => connection.prepare({ ...view, _id: document['_id'] }).stored);
      if (!isDeepStrictEqual(again, stored)) return yield* refuseBecause('It changes the document');
    }
    return { document, view };
  });

const prepares = (
  connection: Connection,
): connection is Connection & Required<Pick<Connection, 'prepare'>> => !!connection.prepare;

/** Validates and writes one document, and gives it as the client reads it. */
const inserting = (
  connection: Connection,
  schema: StandardSchemaV1 | undefined,
  collection: string,
  document: Document,
) =>
  Effect.gen(function* () {
    // Only a driver that predicts the read has its inserts checked, on a copy of the document.
    const checking = schema && prepares(connection) ? connection : undefined;
    const input = schema
      ? yield* attempt(() =>
          validate(
            schema,
            checking ? isolated(document) : document,
            `The document for ${collection}`,
          ),
        )
      : document;
    yield* checkDocument(input);
    if (schema && checking) {
      // Everything is checked before the write, so nothing can reject a document once stored.
      const prepared = yield* checked(checking, schema, collection, {
        given: document['_id'],
        input,
      });
      yield* attempt(() => connection.insert(collection, prepared.document));
      return prepared.view;
    }
    const stored = yield* attempt(() => connection.insert(collection, input));
    const [item] = yield* attempt(() => read(schema, collection, [stored]));
    if (!item) throw new DatabaseError({ message: 'The database returned no document' });
    return item;
  });

/** The commands of the client over one connection; every argument is checked before the driver. */
function commands(connection: Connection, schemas: DocumentSchemas): Plain {
  const schemaOf = (collection: string) => schemas[collection];
  const find = (collection: string, filter: DocumentFilter | undefined, limit?: number) =>
    settle(
      Effect.gen(function* () {
        yield* checkCollection(collection);
        yield* checkFilter(filter);
        const found = yield* attempt(() => connection.find(collection, filter ?? {}, limit));
        return yield* attempt(() => read(schemaOf(collection), collection, found));
      }),
    );
  return {
    find: (collection, filter) => find(collection, filter),
    get: async (collection, filter) => (await find(collection, filter, 1))[0],
    count: (collection, filter) =>
      settle(
        Effect.gen(function* () {
          yield* checkCollection(collection);
          yield* checkFilter(filter);
          return yield* attempt(() => connection.count(collection, filter ?? {}));
        }),
      ),
    insert: (collection, document) =>
      settle(
        Effect.gen(function* () {
          yield* checkCollection(collection);
          yield* checkDocument(document);
          return yield* inserting(connection, schemaOf(collection), collection, document);
        }),
      ),
  };
}

/**
 * Opens typed access to a document database through its driver.
 *
 * @param driver - The technology of the database.
 * @param outputs - The outputs of the acquired resource, such as `url`.
 * @param options - The `database` to use and, optionally, a Standard Schema per collection.
 * @returns A connected client; disposing it closes the connection.
 * @throws If the driver cannot connect; the message is the driver's.
 * @remarks Collections, filters and documents are checked here, before the driver is called.
 */
export async function documentClient<C extends DocumentSchemas>(
  driver: DocumentDriver,
  outputs: Readonly<Record<string, string>>,
  options: { readonly database: string; readonly collections?: C },
): Promise<DocumentClient<C>>;
export async function documentClient(
  driver: DocumentDriver,
  outputs: Readonly<Record<string, string>>,
  options: { readonly database: string; readonly collections?: DocumentSchemas },
): Promise<unknown> {
  const scope = Effect.runSync(Scope.make());
  const failures: DatabaseFailure[] = [];
  const signal = new AbortController().signal;
  const connection: DocumentConnection = await settle(
    Scope.provide(
      open(
        { connect: (urls) => driver.connect(urls, { database: options.database, signal }) },
        outputs,
        signal,
        (error) => failures.push(error),
      ),
      scope,
    ),
  );
  let disposed = false;
  return {
    ...commands(connection, options.collections ?? {}),
    async [Symbol.asyncDispose]() {
      if (disposed) return;
      disposed = true;
      await settle(Scope.close(scope, Exit.void));
      const [failure] = failures;
      if (failure) throw failure;
    },
  };
}
