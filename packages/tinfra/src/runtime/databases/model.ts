import type { RelationalDriver } from './relational/driver';
import type { SqlMember } from './relational/sql';
import type { Tables } from './relational/tables';
import type { DatabaseSchema } from './schema';

/**
 * Typed access to the rows of a database, generated from its schema, for assertions and fixtures;
 * there is no update or delete. Only resources that Tinfra itself starts offer one.
 *
 * @typeParam S - The generated `schema`, so table names, keys, filters and rows are checked.
 * @typeParam D - The driver, which proves whether the client has `sql`.
 * @remarks Disposing it, or the scope that built it, closes its connection.
 */
export type RelationalClient<
  S extends DatabaseSchema,
  D extends RelationalDriver = RelationalDriver,
> = Tables<S> & SqlMember<D> & AsyncDisposable;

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
}
