import type { container } from '../../runtime/resources/providers';
import {
  dataView,
  documentClientWith,
  onDemand,
  onDemandKeyValueClient,
  relationalClientWith,
} from '../../runtime/databases';
import type {
  DatabaseSchema,
  DocumentClient,
  DocumentDriver,
  DocumentSchemas,
  KeyValueClient,
  KeyValueConnection,
  KeyValueDriver,
  RelationalClient,
  RelationalDriver,
  SqlMember,
} from '../../runtime/databases';
import type { DataClient, DataResource, Isolation } from '../../runtime/resources';
import type { derived } from './overrides';
import type { ContainerBuild, ContainerOverrides } from './overrides';

/**
 * The contract of a containerized technology: its defaults and a pure function from its own options.
 *
 * @typeParam Options - The options specific to the technology, all of them optional.
 * @typeParam Extra - Names of the derived outputs (for example `url`).
 * @typeParam Protocol - The protocol of the endpoint the server listens on.
 */
export interface ContainerResourceSpec<
  Options,
  Extra extends string,
  Protocol extends string = string,
> {
  /** Stable lowercase name, unique in the catalog. */
  readonly name: string;
  /** Image used unless the user overrides it; its tag must be pinned, never `latest`. */
  readonly defaultImage: string;
  /** Port the server listens on inside the image, unless the user overrides it. */
  readonly defaultPort: number;
  /** The protocol of that port, such as `postgres`; the resource declares it as the endpoint `url`. */
  readonly protocol: Protocol;
  /** Environment names the outputs depend on that `build` does not set; `container.env` cannot either. */
  readonly protectedEnv?: readonly string[];
  /**
   * Pure and deterministic: no I/O, the same result for the same arguments.
   *
   * @param options - The options of the technology.
   * @param port - The port the server is expected on; a probe that names a port uses this one.
   */
  build(options: Options | undefined, port: number): ContainerBuild<Extra>;
  /**
   * The database technology: lets Tinfra read the schema and open a typed client. Only databases a
   * resource starts offer it, so the client never reaches a borrowed database.
   */
  readonly relationalDriver?: RelationalDriver;
  /**
   * The key-value technology: lets Tinfra open a typed client of the keys. Only stores a resource
   * starts offer it, so the client never reaches a borrowed store. Not combined with `relationalDriver`.
   */
  readonly keyValueDriver?: KeyValueDriver;
  /**
   * The document technology: lets Tinfra open a typed client of the documents. Only databases a
   * resource starts offer it, so the client never reaches a borrowed database. Not combined with
   * the other drivers.
   */
  readonly documentDriver?: DocumentDriver;
  /**
   * Gives each test or test file a private copy of the resource, for `bind(..., { isolate })`.
   * With `migrate`, its port also says where the template is, through `templateUrl`.
   *
   * @returns The isolation port of the resource.
   */
  isolation?(): Isolation;
}

/** The one endpoint of a container resource; its default value is the `url` output. */
export type Listener<Protocol extends string> = Readonly<
  Record<'url', { readonly protocol: Protocol; readonly port: number; readonly hostPort?: number }>
>;

export type Derived = keyof typeof derived;

type Described<Extra extends string, Protocol extends string> = Omit<
  ReturnType<typeof container<Extra | Derived, Listener<Protocol>>>,
  'isolation' // A technology may isolate its copies, unlike a bare container: its spec says.
>;

/**
 * The function `defineContainerResource` returns: call it to describe the resource.
 *
 * @typeParam Offers - What the resource offers besides its outputs, such as its key-value client.
 */
export type ContainerResourceFactory<
  Options,
  Extra extends string,
  Offers = unknown,
  Protocol extends string = string,
> = ((
  options?: Options & { readonly container?: ContainerOverrides },
  // Offers first: its signature is the one a call picks.
) => Offers & Described<Extra, Protocol>) & {
  readonly spec: ContainerResourceSpec<Options, Extra, Protocol>;
};

/**
 * The factory of a relational database: its declaration takes the generated `schema` of its rows.
 * Without `schema` the client has no tables, only `sql` if the driver proves it.
 */
export type RelationalResourceFactory<
  Options,
  Extra extends string,
  Offers,
  Protocol extends string,
  Driver extends RelationalDriver,
> = (<const Schema extends DatabaseSchema>(
  options: Options & { readonly container?: ContainerOverrides; readonly schema: Schema },
) => Offers & Described<Extra, Protocol> & DataResource<RelationalClient<Schema, Driver>>) &
  ((
    options?: Options & { readonly container?: ContainerOverrides },
    // The data last: `Described` also names `dataClient`, and inference reads the last one.
  ) => Offers & Described<Extra, Protocol> & DataResource<SqlMember<Driver> & AsyncDisposable>) & {
    readonly spec: ContainerResourceSpec<Options, Extra, Protocol>;
  };

/**
 * The factory of a key-value store: its tests get a client of what the connection of its driver
 * offers.
 */
export type KeyValueResourceFactory<
  Options,
  Extra extends string,
  Offers,
  Protocol extends string,
  Connection extends KeyValueConnection,
> = ((
  options?: Options & { readonly container?: ContainerOverrides },
  // The data last, as for a database.
) => Offers & Described<Extra, Protocol> & DataResource<KeyValueClient<Connection>>) & {
  readonly spec: ContainerResourceSpec<Options, Extra, Protocol>;
};

/**
 * The factory of a document database: its declaration takes the logical `database` of the client
 * and, for validated documents, their `collections`. Without `database` there is no client.
 */
export type DocumentResourceFactory<
  Options,
  Extra extends string,
  Offers,
  Protocol extends string,
  Driver extends DocumentDriver,
> = (<const Collections extends DocumentSchemas | undefined = undefined>(
  options: Options & {
    readonly container?: ContainerOverrides;
    readonly database: string;
    readonly collections?: Collections;
  },
) => Offers & Described<Extra, Protocol> & DataResource<DocumentClient<Collections, Driver>>) &
  ContainerResourceFactory<Options, Extra, Offers, Protocol>;

/** The optional database ports of a resource, as `ContainerResourceSpec` describes them. */
export type ResourceCapabilities = Pick<
  ContainerResourceSpec<never, string>,
  'relationalDriver' | 'keyValueDriver' | 'documentDriver' | 'isolation'
>;

/** What a resource declares about its data, next to how it runs. */
export interface DataOptions {
  readonly schema?: DatabaseSchema;
  readonly database?: string;
  readonly collections?: DocumentSchemas;
}

/**
 * The data client of a resource: a relational or key-value one always offers it, a document one
 * only when its declaration names the database. It connects when a test first uses it.
 */
export function dataClientOf(
  drivers: {
    readonly relationalDriver?: RelationalDriver;
    readonly keyValueDriver?: KeyValueDriver;
    readonly documentDriver?: DocumentDriver;
  },
  data?: DataOptions,
): DataClient<unknown> | undefined {
  const connect = connectedDataClient(drivers, data);
  return connect && Object.assign(connect, { scoped: dataView });
}

function connectedDataClient(
  { relationalDriver, keyValueDriver, documentDriver }: Parameters<typeof dataClientOf>[0],
  data?: DataOptions,
): DataClient<unknown> | undefined {
  if (keyValueDriver)
    return (outputs, context) => onDemandKeyValueClient(keyValueDriver, outputs, context);
  if (relationalDriver) {
    const schema = data?.schema ?? {};
    return (outputs, { signal }) =>
      relationalClientWith(onDemand, relationalDriver, outputs, { schema, signal });
  }
  return documentDriver && documentDataClient(documentDriver, data);
}

function documentDataClient(
  driver: DocumentDriver,
  { database, collections }: DataOptions = {},
): DataClient<unknown> | undefined {
  if (database === undefined) return undefined;
  const declared = { database, ...(collections ? { collections } : {}) };
  return (outputs, { signal }) =>
    documentClientWith(onDemand, driver, outputs, { ...declared, signal });
}
