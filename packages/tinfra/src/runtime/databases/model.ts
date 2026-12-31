import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Document, DocumentFilter } from './documents/driver';
import type { DatabaseSchema, Insert, Key, Row, Where } from './schema';

/**
 * Typed access to the rows of a database, generated from its schema. For assertions on persisted
 * state and for inserting fixtures; there is no update or delete.
 *
 * @typeParam S - The generated `schema`, so table names, keys, filters and rows are checked.
 * @remarks Disposing it (`await using`, or the scope that built it) closes its connection.
 */
export interface RelationalClient<S extends DatabaseSchema> extends AsyncDisposable {
  /**
   * One row by primary key.
   *
   * @param table - A table of the schema; it needs a primary key.
   * @param key - The key value, or an object of the key columns when the key has several.
   * @returns The row, or `undefined` when none has that key.
   * @throws If the table has no primary key, or the row does not match the schema (stale `schema.ts`).
   */
  get<const T extends keyof S & string>(table: T, key: Key<S[T]>): Promise<Row<S[T]> | undefined>;
  /**
   * The rows whose columns equal the filter, ordered by primary key.
   *
   * @param table - A table of the schema.
   * @param where - Equality filter; every row when omitted.
   * @returns The rows.
   * @throws If a row does not match the schema (stale `schema.ts`).
   */
  find<const T extends keyof S & string>(
    table: T,
    where?: Where<S[T]>,
  ): Promise<readonly Row<S[T]>[]>;
  /**
   * How many rows equal the filter.
   *
   * @param table - A table of the schema.
   * @param where - Equality filter; every row when omitted.
   * @returns The count.
   */
  count<const T extends keyof S & string>(table: T, where?: Where<S[T]>): Promise<number>;
  /**
   * Inserts one row and returns it as stored, with the values the database generated.
   *
   * @param table - A table of the schema.
   * @param values - The columns to set; the database fills defaults and identities for the rest.
   * @returns The stored row.
   * @throws If a column is unknown or always generated, or the database rejects the row (constraint).
   * @remarks Only resources that Tinfra itself starts offer a client, so fixtures are never written to
   * a borrowed database.
   */
  insert<const T extends keyof S & string>(table: T, values: Insert<S[T]>): Promise<Row<S[T]>>;
}

/**
 * How a resource tells its schema, for `Tinfra.introspect`. Only resources that hold structured data
 * (databases) offer it.
 */
export interface SchemaSource {
  /**
   * Reads the schema of the running resource.
   *
   * @param outputs - The outputs of the acquired resource, such as `url`.
   * @param options - `signal` aborts when the run is cancelled.
   * @returns The tables with their columns and primary keys.
   */
  introspect(
    outputs: Readonly<Record<string, string>>,
    options: { readonly signal: AbortSignal },
  ): Promise<DatabaseSchema>;
  /**
   * Opens read access to the running resource, typed by its generated schema; see `Tinfra.bind` with `schema`.
   *
   * @param outputs - The outputs of the acquired resource, such as `url`.
   * @param schema - The generated `schema`, which names the tables, columns and keys to read.
   * @returns The client; the scope that holds it disposes it.
   */
  client?<S extends DatabaseSchema>(
    outputs: Readonly<Record<string, string>>,
    schema: S,
  ): Promise<RelationalClient<S>>;
}

/** Standard Schemas by collection name, to type and validate what a document client reads and inserts. */
export type DocumentSchemas = Readonly<Record<string, StandardSchemaV1>>;

/** No collection has a schema: the default of {@link DocumentClient}. */
export type NoSchemas = Readonly<Record<string, never>>;

type Output<C extends DocumentSchemas, K extends string> = K extends keyof C
  ? [C[K]] extends [never]
    ? Document
    : StandardSchemaV1.InferOutput<C[K]>
  : Document;
type Input<C extends DocumentSchemas, K extends string> = K extends keyof C
  ? [C[K]] extends [never]
    ? Document
    : StandardSchemaV1.InferInput<C[K]>
  : Document;

/**
 * Typed access to the collections of a document database, for assertions and fixtures. It offers
 * no update, delete, aggregation or operator: a filter is equality on top-level fields.
 *
 * @typeParam C - The Standard Schemas given by collection; their collections are typed and validated, the others are plain {@link Document}s.
 * @remarks Disposing it (`await using`, or the scope that built it) closes its connection. Only
 * resources that Tinfra itself starts offer one, so fixtures are never written to a borrowed database.
 */
export interface DocumentClient<C extends DocumentSchemas = NoSchemas> extends AsyncDisposable {
  /**
   * The first document that matches, by `_id` order.
   *
   * @param collection - A non-empty name without `$` or NUL, not starting with `system.`.
   * @param filter - Equality on top-level fields (string, number, boolean or null).
   * @returns The document, or `undefined` when none matches.
   * @throws If the collection or filter is invalid, or a stored document does not match its schema.
   */
  get<const K extends string>(
    collection: K,
    filter: DocumentFilter,
  ): Promise<Output<C, K> | undefined>;
  /**
   * The documents that match, ordered by `_id`.
   *
   * @param collection - A collection name.
   * @param filter - Equality on top-level fields; every document when omitted.
   * @throws If the collection or filter is invalid, or a stored document does not match its schema.
   */
  find<const K extends string>(
    collection: K,
    filter?: DocumentFilter,
  ): Promise<readonly Output<C, K>[]>;
  /**
   * How many documents match.
   *
   * @param collection - A collection name.
   * @param filter - Equality on top-level fields; every document when omitted.
   */
  count(collection: string, filter?: DocumentFilter): Promise<number>;
  /**
   * Stores one document, creating the collection when it is new.
   *
   * @param collection - A collection name.
   * @param document - An object whose fields do not start with `$`; checked against the collection's schema if it has one.
   * @returns The document as stored, with the `_id` the database generated (as a string) when none was given.
   * @throws If the document does not match its schema or the database rejects it.
   */
  insert<const K extends string>(collection: K, document: Input<C, K>): Promise<Output<C, K>>;
}

/** How a resource that holds documents offers its {@link DocumentClient}. */
export interface DocumentSource {
  /**
   * Opens access to the running resource; see `Tinfra.bind` with `documents`.
   *
   * @param outputs - The outputs of the acquired resource, such as `url`.
   * @param options - The `database` to use and a Standard Schema per collection.
   * @returns The client; the scope that holds it disposes it.
   */
  client<C extends DocumentSchemas>(
    outputs: Readonly<Record<string, string>>,
    options: { readonly database: string; readonly collections?: C },
  ): Promise<DocumentClient<C>>;
}
