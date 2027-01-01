import type { StandardSchemaV1 } from '@standard-schema/spec';
import { viewable } from '../view';
import { session } from '../relational/open';
import type { Opener } from '../relational/open';
import { commands } from './commands';
import type {
  Document,
  DocumentDriver,
  DocumentFilter,
  DocumentSchemas,
  FilterValue,
} from './driver';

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
export function documentClient(
  driver: DocumentDriver,
  outputs: Readonly<Record<string, string>>,
  options: {
    readonly database: string;
    readonly collections?: DocumentSchemas;
    readonly signal: AbortSignal;
  },
): Promise<unknown> {
  return documentClientWith(session, driver, outputs, options);
}

/** {@link documentClient} with the way its connection is opened. */
export async function documentClientWith(
  opener: Opener,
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
  return viewable(await opener(connector, outputs, signal), (own) => {
    const { get, first, ...reads } = commands(own, collections);
    return {
      ...reads,
      ...(driver.identity ? { get } : {}),
      ...(driver.ordered ? { first } : {}),
      [Symbol.asyncDispose]: () => own[Symbol.asyncDispose](),
    };
  });
}
