/** A document as a store holds it; an `_id` that the store generated is given back as a string. */
export type Document = Readonly<Record<string, unknown>>;

/** The values a filter can compare with equality. */
export type FilterValue = string | number | boolean | null;

/** Equality on top-level fields; every field must match. */
export type DocumentFilter = Readonly<Record<string, FilterValue>>;

/** One open connection to a document database; disposing it closes the connection. */
export interface DocumentConnection extends AsyncDisposable {
  /** The documents of a collection that match the filter, ordered by `_id`; at most `limit` when given. */
  find(
    collection: string,
    filter: DocumentFilter,
    limit: number | undefined,
  ): Promise<readonly Document[]>;
  /** How many documents match the filter. */
  count(collection: string, filter: DocumentFilter): Promise<number>;
  /** Stores a document, creating the collection when it is new, and returns it as stored. */
  insert(collection: string, document: Document): Promise<Document>;
  /**
   * Prepares a write without writing or changing `document`. Implement it when the database gives
   * some values back in another form: the client validates `stored` first, hands `document` to
   * `insert` only when the schema accepts it, and gives the validated `stored` back.
   */
  prepare?(document: Document): {
    /** What `insert` has to be given, with its `_id` already assigned. */
    readonly document: Document;
    /** What a read gives after that insert: a new value that shares nothing with the others. */
    readonly stored: Document;
  };
}

/**
 * How Tinfra talks to one document database. A technology is a value that implements this port;
 * the client imports no technology, so a driver can live outside this repository.
 */
export interface DocumentDriver {
  /**
   * Opens a connection to a running server.
   *
   * @param outputs - The outputs of the acquired resource, such as `url`.
   * @param options - The `database` to use and a `signal` that aborts the attempt.
   * @returns The connection; the caller disposes it.
   * @throws With a message that never includes the connection URL or credentials.
   */
  connect(
    outputs: Readonly<Record<string, string>>,
    options: { readonly database: string; readonly signal: AbortSignal },
  ): Promise<DocumentConnection>;
}

/** A filter of a {@link CollectionDriver}: equality with a scalar or with one of its identities. */
export type CollectionQuery<Id> = Readonly<Record<string, FilterValue | Id>>;

/**
 * One open connection of a {@link CollectionDriver}. Every document it stores or gives back holds in
 * `_id` the identity the database keeps it under, with its native type: a string never stands for an
 * identity of another type that is spelled the same.
 */
export interface CollectionConnection<Id = unknown> extends AsyncDisposable {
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
    filter: CollectionQuery<Id>,
    limit: number | undefined,
  ): Promise<readonly Document[]>;
  count(collection: string, filter: CollectionQuery<Id>): Promise<number>;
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
 * The port of a document database that keeps identity exact. `identity` gives clients `get` and
 * `ordered` gives them `first`; a driver that cannot keep the promise says `false`.
 */
export interface CollectionDriver<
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
  ): Promise<CollectionConnection<Id>>;
}
