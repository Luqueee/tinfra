import type { StandardSchemaV1 } from '@standard-schema/spec';
import { Effect, Exit, Scope } from 'effect';
import type { DocumentClient, DocumentSchemas } from '../model';
import type { DatabaseFailure } from '../relational/errors';
import { DatabaseError } from '../relational/errors';
import { attempt, open, refuse, settle, step } from '../relational/open';
import { checkCollection } from './collections';
import type { Document, DocumentConnection, DocumentDriver, DocumentFilter } from './driver';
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

/** Validates and writes one document, and gives it as the client reads it. */
const inserting = (
  connection: Connection,
  schema: StandardSchemaV1 | undefined,
  collection: string,
  document: Document,
) =>
  Effect.gen(function* () {
    const input = schema
      ? yield* attempt(() => validate(schema, document, `The document for ${collection}`))
      : document;
    yield* checkDocument(input);
    const prepared = schema && (yield* step(() => connection.prepare?.(input)));
    if (schema && prepared) {
      // The view is validated before the write, so nothing can reject a document once stored.
      const view = yield* attempt(() =>
        validate(schema, prepared.stored, `A document of ${collection}`),
      ).pipe(Effect.mapError(unreadable(collection)));
      yield* attempt(() => connection.insert(collection, prepared.document));
      return view;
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
