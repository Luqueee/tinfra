import type { StandardSchemaV1 } from '@standard-schema/spec';
import { Effect } from 'effect';
import { isFields } from '../schema';
import type { DatabaseFailure } from '../relational/errors';
import { attempt, refuse, session, single, step } from '../relational/open';
import type { Session } from '../relational/open';
import type {
  Document,
  DocumentConnection,
  DocumentDriver,
  DocumentFilter,
  DocumentSchemas,
  FilterValue,
} from './driver';
import { checkIdentity, isScalarId, prepare, readOne } from './validation';

/** A driver that says nothing about its identities adds none to what a filter takes. */
type Known<Id> = unknown extends Id ? never : Id;

type AnyId<Id> = Id | string | number | boolean;

type Names<C> = C extends DocumentSchemas ? keyof C & string : string;

type Dynamic<Id> = Document & { readonly _id: AnyId<Id> };

/**
 * An output with its declared `_id`. One that may be left out can hold the identity the driver
 * generated, when the schema drops it instead of refusing it, so the type says so.
 */
type Declared<O, Id> = undefined extends O[keyof O & '_id']
  ? { [F in keyof O as F extends '_id' ? never : F]: O[F] } & {
      readonly _id: Exclude<O[keyof O & '_id'], undefined> | Id;
    }
  : O;

/** The output of a schema with its identity, which the schema may leave out. */
type StoredOutput<O, Id> = O extends object
  ? '_id' extends keyof O
    ? Declared<O, Id>
    : O & { readonly _id: AnyId<Id> }
  : Dynamic<Id>;

/** The input of a schema, which may carry the identity to store it under. */
type StoredInput<I, Id> = I extends object
  ? '_id' extends keyof I
    ? I
    : I & { readonly _id?: AnyId<Id> }
  : Document;

/** A document of a collection as the client gives it back. */
export type Stored<C, K, Id> = C extends DocumentSchemas
  ? StoredOutput<StandardSchemaV1.InferOutput<C[K & keyof C]>, Id>
  : Dynamic<Id>;

type Input<C, K, Id> = C extends DocumentSchemas
  ? StoredInput<StandardSchemaV1.InferInput<C[K & keyof C]>, Id>
  : Document;

/** Equality on the top-level fields that compare: scalars and identities, typed as they are read. */
export type Filter<C, K, Id> = C extends DocumentSchemas
  ? {
      readonly [
        F in keyof Stored<C, K, Id> as [Extract<Stored<C, K, Id>[F], FilterValue | Id>] extends [
          never,
        ]
          ? never
          : F
      ]?: Extract<Stored<C, K, Id>[F], FilterValue | Id>;
    }
  : DocumentFilter<Id>;

/**
 * A name typed as a union takes only a value that suits every collection it may be, so it cannot
 * take the document or the identity of another collection.
 */
type InputOf<C, K, Id> = (K extends unknown ? (document: Input<C, K, Id>) => void : never) extends (
  document: infer V,
) => void
  ? V
  : never;
type IdOf<C, K, Id> = (K extends unknown ? (id: Stored<C, K, Id>['_id']) => void : never) extends (
  id: infer V,
) => void
  ? V
  : never;

export interface Collections<C, Id> {
  /** Every match, in ascending `_id` order when the driver has one. */
  find<const K extends Names<C>>(
    collection: K,
    filter?: Filter<C, K, Id>,
  ): Promise<readonly Stored<C, K, Id>[]>;
  /** The only match; rejects when there is none or more than one. */
  one<const K extends Names<C>>(
    collection: K,
    filter?: Filter<C, K, Id>,
  ): Promise<Stored<C, K, Id>>;
  count<const K extends Names<C>>(collection: K, filter?: Filter<C, K, Id>): Promise<number>;
  /** Stores the output of the schema and gives back the stored document with its `_id`. */
  insert<const K extends Names<C>>(
    collection: K,
    document: InputOf<C, K, Id>,
  ): Promise<Stored<C, K, Id>>;
}

export interface CollectionById<C, Id> {
  /** The document stored under exactly this identity, or `undefined`. */
  get<const K extends Names<C>>(
    collection: K,
    id: IdOf<C, K, Id>,
  ): Promise<Stored<C, K, Id> | undefined>;
}

export interface CollectionFirst<C, Id> {
  /** The match with the lowest `_id`, or `undefined`. */
  first<const K extends Names<C>>(
    collection: K,
    filter?: Filter<C, K, Id>,
  ): Promise<Stored<C, K, Id> | undefined>;
}

/**
 * Typed access to the collections of a document database, for assertions and fixtures; there is no
 * update or delete. `get` and `first` exist only where the type of the driver proves them. Without a
 * driver type it is that of a database with exact identities and order.
 *
 * @typeParam C - The Standard Schemas given by collection; without them documents are plain.
 * @remarks Disposing it, or the scope that built it, closes its connection. Only resources that
 * Tinfra itself starts offer one, so fixtures are never written to a borrowed database.
 */
export type DocumentClient<
  C extends DocumentSchemas | undefined = undefined,
  D extends DocumentDriver = DocumentDriver<object, true, true>,
> =
  D extends DocumentDriver<infer Id, infer Identity, infer Ordered>
    ? Collections<C, Known<Id>> &
        ([Identity] extends [true] ? CollectionById<C, Known<Id>> : object) &
        ([Ordered] extends [true] ? CollectionFirst<C, Known<Id>> : object) &
        AsyncDisposable
    : never;

const checkCollection = (name: unknown) =>
  typeof name === 'string' && name.length > 0 && !name.startsWith('system.') && !/[$\0]/.test(name)
    ? Effect.void
    : refuse('A collection must be a non-empty string without "$", NUL or a "system." prefix');

function checkFilter(connection: DocumentConnection, filter: unknown) {
  if (filter === undefined) return Effect.succeed({});
  if (!isFields(filter)) return refuse('A filter must be an object');
  for (const [field, value] of Object.entries(filter)) {
    if (field.length === 0 || field.startsWith('$') || /[.\0]/.test(field))
      return refuse(`A filter compares top-level fields by equality; "${field}" is not one`);
    if (value !== null && !isScalarId(value) && !connection.identifies(value))
      return refuse(
        `The filter value of "${field}" must be a string, number, boolean, null or identity`,
      );
  }
  return Effect.succeed(filter);
}

/** With schemas, their collections are the only ones there are. */
const known = (schemas: DocumentSchemas | undefined, collection: string) =>
  schemas && !Object.hasOwn(schemas, collection)
    ? refuse(`Unknown collection: ${collection}`)
    : checkCollection(collection);

/** Runs one command on a collection that the client has, with a filter it accepts. */
function runner(opened: Session<DocumentConnection>, schemas: DocumentSchemas | undefined) {
  return <A>(
    collection: string,
    filter: unknown,
    command: (
      connection: DocumentConnection,
      query: DocumentFilter<unknown>,
    ) => Effect.Effect<A, DatabaseFailure>,
  ) =>
    opened.run((connection) =>
      Effect.gen(function* () {
        yield* known(schemas, collection);
        const query = yield* checkFilter(connection, filter);
        return yield* command(connection, query);
      }),
    );
}

function commands(opened: Session<DocumentConnection>, schemas: DocumentSchemas | undefined) {
  const run = runner(opened, schemas);
  const read = (collection: string, stored: Document) =>
    readOne(schemas?.[collection], collection, stored);
  /** The matches, validated one at a time. */
  const matches = (
    connection: DocumentConnection,
    collection: string,
    query: DocumentFilter<unknown>,
    limit?: number,
  ) =>
    attempt(() => connection.find(collection, query, limit)).pipe(
      Effect.flatMap((found) => Effect.forEach(found, (stored) => read(collection, stored))),
    );
  return {
    find: (collection: string, filter?: unknown) =>
      run(collection, filter, (connection, query) => matches(connection, collection, query)),
    first: (collection: string, filter?: unknown) =>
      run(collection, filter, (connection, query) =>
        matches(connection, collection, query, 1).pipe(Effect.map(([found]) => found)),
      ),
    one: (collection: string, filter?: unknown) =>
      run(collection, filter, (connection, query) =>
        attempt(() => connection.find(collection, query, 2)).pipe(
          Effect.flatMap((found) => step(() => single(found, `document of ${collection}`, filter))),
          Effect.flatMap((only) => read(collection, only)),
        ),
      ),
    get: (collection: string, id: unknown) =>
      run(collection, undefined, (connection) =>
        step(() => checkIdentity(connection, id, 'The argument of get')).pipe(
          Effect.andThen(matches(connection, collection, { _id: id }, 1)),
          Effect.map(([found]) => found),
        ),
      ),
    count: (collection: string, filter?: unknown) =>
      run(collection, filter, (connection, query) =>
        attempt(() => connection.count(collection, query)),
      ),
    insert: (collection: string, document: unknown) =>
      run(collection, undefined, (connection) =>
        prepare(connection, schemas?.[collection], collection, document).pipe(
          Effect.flatMap((written) => attempt(() => connection.insert(collection, written))),
          Effect.flatMap((stored) => read(collection, stored)),
        ),
      ),
  };
}

/**
 * Opens the collections of a document database. With `collections`, their names are the only ones
 * there are, and each document is validated by the schema of its own.
 *
 * @param options - The `database`, the schemas, and a `signal` that cancels and closes.
 */
export function documentClient<
  D extends DocumentDriver,
  const C extends DocumentSchemas | undefined = undefined,
>(
  driver: D,
  outputs: Readonly<Record<string, string>>,
  options: { readonly database: string; readonly collections?: C; readonly signal: AbortSignal },
): Promise<DocumentClient<C, D>>;
export async function documentClient(
  driver: DocumentDriver,
  outputs: Readonly<Record<string, string>>,
  options: {
    readonly database: string;
    readonly collections?: DocumentSchemas;
    readonly signal: AbortSignal;
  },
): Promise<unknown> {
  const { database, collections, signal } = options;
  const connector = {
    connect: (given: Readonly<Record<string, string>>, abort: { readonly signal: AbortSignal }) =>
      driver.connect(given, { database, ...abort }),
  };
  const opened = await session(connector, outputs, signal);
  const { get, first, ...reads } = commands(opened, collections);
  return {
    ...reads,
    ...(driver.identity ? { get } : {}),
    ...(driver.ordered ? { first } : {}),
    [Symbol.asyncDispose]: () => opened[Symbol.asyncDispose](),
  };
}
