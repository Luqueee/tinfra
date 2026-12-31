import { defineSqlDriver, refuseMigration } from '../../../runtime/databases';
import { relationalIsolation } from '../../../runtime/resources/providers/isolation';
import type { IsolatingSpec, RelationalDriver, SqlDriver } from '../../../runtime/databases';
import type { Isolation } from '../../../runtime/resources';
import type { Connection, ExecuteValues, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { primaryKey, readCatalog } from './catalog';
import { mysqlDialect } from './dialect';
import { constraint, refused } from './errors';
import { mysqlIsolationSpec } from './isolation';
import { loadMysql } from './loader';

const { quote } = mysqlDialect;

/** A value as the server takes it; JSON values travel as text. */
function bind(value: unknown): ExecuteValues {
  switch (typeof value) {
    case 'string':
    case 'number':
    case 'bigint':
    case 'boolean':
      return value;
    default:
      return value === null || value instanceof Date || value instanceof Uint8Array
        ? value
        : JSON.stringify(value);
  }
}

/**
 * MySQL 8 authenticates with `caching_sha2_password`, which over a connection without TLS needs the
 * server's public key. Fetching it is safe only when nobody can sit on the path: on loopback, where
 * the containers Tinfra starts listen. Anywhere else the connection must use TLS or the URL must opt in.
 */
const loopback = (url: string) =>
  ['127.0.0.1', 'localhost', '[::1]'].includes(URL.canParse(url) ? new URL(url).hostname : '');

async function connect(outputs: Readonly<Record<string, string>>, signal: AbortSignal) {
  const { createConnection } = await loadMysql();
  const connecting = createConnection({
    uri: outputs['url'] ?? '',
    allowPublicKeyRetrieval: loopback(outputs['url'] ?? ''),
    // bigint and decimal as strings, like pg: a JS number would lose precision.
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
  connecting.catch(() => undefined);
  const cancelled = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
  );
  try {
    signal.throwIfAborted();
    return await Promise.race([connecting, cancelled]);
  } catch {
    // A connection that opens after the failure is closed, so none is left behind.
    void connecting.then((client) => client.end()).catch(() => undefined);
    throw refused();
  }
}

/** Statements in flight per connection: `end` would wait for them, so it is destroyed instead. */
const pending = new WeakMap<Connection, number>();

/**
 * Runs one statement with the server's own parameters: nothing is written into the text, whatever
 * the SQL mode of the server says about quotes.
 */
function execute<T extends ResultSetHeader | RowDataPacket[]>(
  client: Connection,
  text: string,
  values: readonly unknown[],
): Promise<T> {
  const count = (change: number) => pending.set(client, (pending.get(client) ?? 0) + change);
  // Binding can throw: only a statement that was sent is counted.
  const running = client.execute<T>(text, values.map(bind));
  count(1);
  return running.then(([result]) => result).finally(() => count(-1));
}

/**
 * The key the database will not have to be asked for: each column as given, or the number an
 * `AUTO_INCREMENT` column generated. A key the database fills in any other way cannot be read back,
 * so it is refused before anything is written.
 */

async function insert(
  client: Connection,
  { table, values }: { readonly table: string; readonly values: Readonly<Record<string, unknown>> },
): Promise<unknown> {
  const key = await primaryKey(client, table);
  if (!key.length)
    throw new Error(`Table ${table} has no primary key; MySQL cannot return the stored row`);
  const unknown = key.find(({ name, generated }) => !generated && values[name] === undefined);
  if (unknown)
    throw new Error(
      `Table ${table}: MySQL cannot return the stored row, its key column ${unknown.name} is not given and is not AUTO_INCREMENT`,
    );
  const names = Object.keys(values);
  const marks = names.map(() => '?').join(', ');
  const result = await execute<ResultSetHeader>(
    client,
    `INSERT INTO ${quote(table)} (${names.map(quote).join(', ')}) VALUES (${marks})`,
    names.map((name) => values[name]),
  );
  // An omitted or zero AUTO_INCREMENT key is the only value the caller never sees.
  const where = key.map(({ name, generated }) =>
    generated && !Number(values[name]) && result.insertId ? result.insertId : values[name],
  );
  const rows = await execute<RowDataPacket[]>(
    client,
    `SELECT * FROM ${quote(table)} WHERE ${key.map(({ name }) => `${quote(name)} = ?`).join(' AND ')}`,
    where,
  );
  return rows[0];
}

/** Everything MySQL provides to Tinfra: connection, catalog, statements and isolation. */
const spec: IsolatingSpec<Connection> = {
  name: 'mysql',
  dialect: mysqlDialect,
  connect: (outputs, { signal }) => connect(outputs, signal),
  close: async (client) => {
    if (pending.get(client)) client.destroy();
    else await client.end();
  },
  async query(client, { text, values }) {
    const rows = await execute<RowDataPacket[]>(client, text, values);
    return Array.isArray(rows) ? rows : [];
  },
  insert,
  catalog: (client) => readCatalog(client),
  constraint,
  isolation: mysqlIsolationSpec,
};

/** MySQL with its SQL capability; `mysql2` returns an object with names for every row. */
export const mysqlSql: SqlDriver<'named'> = defineSqlDriver(spec, 'named');

/** MySQL as a {@link RelationalDriver}: connects with `mysql2` and reads `information_schema`. */
export const mysqlDriver: RelationalDriver = mysqlSql;

/**
 * Gives each test or test file its own MySQL database, copied from a template that is prepared once
 * per session and binding; see `Resource.isolation`.
 *
 * @returns The isolation port of a MySQL resource.
 * @remarks Needs MySQL 8 or later and an account that may create databases.
 */
export function mysqlIsolation(): Isolation;
export function mysqlIsolation(removed?: unknown): Isolation {
  refuseMigration('mysqlIsolation', removed);
  return relationalIsolation(spec);
}
