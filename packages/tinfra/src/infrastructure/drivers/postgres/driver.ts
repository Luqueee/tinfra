import { defineSqlDriver, refuseMigration } from '../../../runtime/databases';
import { relationalIsolation } from '../../../runtime/resources/providers/isolation';
import type { IsolatingSpec, RelationalDriver, SqlDriver } from '../../../runtime/databases';
import type { Isolation } from '../../../runtime/resources';
import type { Client, QueryConfig } from 'pg';
import { readCatalog } from './catalog';
import { postgresDialect } from './dialect';
import { constraint, refused } from './errors';
import { postgresIsolationSpec } from './isolation';
import { loadPostgres } from './loader';

const closeQuietly = (client: Client) => client.end().catch(() => undefined);

/** Everything PostgreSQL provides to Tinfra: connection, catalog, statements and isolation. */
const spec: IsolatingSpec<Client> = {
  name: 'postgres',
  dialect: postgresDialect,
  async connect(outputs, { signal }) {
    const Client = await loadPostgres();
    const client = new Client({ connectionString: outputs['url'] });
    const connecting = client.connect();
    connecting.catch(() => undefined);
    const cancelled = new Promise<never>((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
    try {
      signal.throwIfAborted();
      await Promise.race([connecting, cancelled]);
    } catch {
      await closeQuietly(client);
      throw refused();
    }
    return client;
  },
  close: (client) => client.end(),
  async query(client, { text, values }) {
    // Without values pg would send the simple protocol, which runs several statements at once.
    const query: QueryConfig & { queryMode: 'extended' } = {
      text,
      values: [...values],
      queryMode: 'extended',
    };
    return (await client.query<Record<string, unknown>>(query)).rows;
  },
  catalog: (client) => readCatalog(client, 'public'),
  constraint,
  isolation: postgresIsolationSpec,
};

/** PostgreSQL with its SQL capability; `pg` returns an object with names for every row. */
export const postgresSql: SqlDriver<'named'> = defineSqlDriver(spec, 'named');

/** PostgreSQL as a {@link RelationalDriver}: connects with `pg` and reads `information_schema`. */
export const postgresDriver: RelationalDriver = postgresSql;

/**
 * Gives each test or test file its own PostgreSQL database, copied from a template that is prepared
 * once per session and binding; see `Resource.isolation`.
 *
 * @returns The isolation port of a PostgreSQL resource.
 * @remarks Needs PostgreSQL 13 or later and a role that may create databases.
 */
export function postgresIsolation(): Isolation;
export function postgresIsolation(removed?: unknown): Isolation {
  refuseMigration('postgresIsolation', removed);
  return relationalIsolation(spec);
}
