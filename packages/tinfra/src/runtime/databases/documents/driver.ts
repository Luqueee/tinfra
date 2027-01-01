import type { StandardSchemaV1 } from '@standard-schema/spec';

/** A document as a store holds it, with its identity in `_id`. */
export type Document = Readonly<Record<string, unknown>>;

/** The values a filter can compare with equality. */
export type FilterValue = string | number | boolean | null;

/** Standard Schemas by collection name, to type and validate what a document client reads and inserts. */
export type DocumentSchemas = Readonly<Record<string, StandardSchemaV1>>;

/** Equality on top-level fields, with a scalar or one of the identities of the driver. */
export type DocumentFilter<Id = never> = Readonly<Record<string, FilterValue | Id>>;

/**
 * One open connection to a document database; disposing it closes the connection. Every document it stores or gives back holds in
 * `_id` the identity the database keeps it under, with its native type: a string never stands for an
 * identity of another type that is spelled the same.
 */
export interface DocumentConnection<Id = unknown> extends AsyncDisposable {
  /** Whether `value` is an identity this technology defines besides strings, numbers and booleans. */
  identifies(value: unknown): value is Id;
  /** An identity no stored document has, for a document that comes without one. */
  newIdentity(): Id;
  /**
   * The matches of a filter, at most `limit` when given, in ascending `_id` order when the driver is
   * `ordered`. A field matches only an equal value: an array that holds it does not.
   */
  find(
    collection: string,
    filter: DocumentFilter<Id>,
    limit: number | undefined,
  ): Promise<readonly Document[]>;
  count(collection: string, filter: DocumentFilter<Id>): Promise<number>;
  /** Stores a document that has its `_id`, and gives it back as the database holds it. */
  insert(collection: string, document: Document): Promise<Document>;
  /**
   * `document` as a later read would give it back, without writing it: a new value that shares
   * nothing with the one given. Implement it when the database gives some values back in another
   * form: the client then writes nothing that the schema would refuse to read.
   */
  stored?(document: Document): Document;
}

/**
 * How Tinfra talks to one document database: a technology is a value that implements this port, so
 * a driver can live outside this repository. `identity` gives clients `get` and `ordered` gives them
 * `first`; a driver that cannot keep the promise says `false`.
 */
export interface DocumentDriver<
  Id = unknown,
  Identity extends boolean = boolean,
  Ordered extends boolean = boolean,
> {
  /** A filter on `_id` matches only the document stored under exactly that value and type. */
  readonly identity: Identity;
  /** `find` gives one total order by `_id`. */
  readonly ordered: Ordered;
  connect(
    outputs: Readonly<Record<string, string>>,
    options: { readonly database: string; readonly signal: AbortSignal },
  ): Promise<DocumentConnection<Id>>;
}
