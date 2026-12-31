import { TinfraError } from '../../../runtime/errors';
import type { IsolationSpec } from '../../../runtime/databases';
import type { Connection, RowDataPacket } from 'mysql2/promise';
import { mysqlDialect } from './dialect';

const quote = (name: string) => mysqlDialect.quote(name);
const minimumMajor = 8;

const databaseUrl = (url: string, name: string) => {
  const next = new URL(url);
  next.pathname = `/${encodeURIComponent(name)}`;
  return next.toString();
};

/** Names of the base tables of a database, and the columns of each that can be written. */
async function tablesOf(admin: Connection, database: string) {
  const [rows] = await admin.query<({ t: string; c: string } & RowDataPacket)[]>(
    `SELECT c.table_name AS t, c.column_name AS c
    FROM information_schema.columns c JOIN information_schema.tables x
      ON x.table_schema = c.table_schema AND x.table_name = c.table_name
    WHERE c.table_schema = ? AND x.table_type = 'BASE TABLE'
      AND c.extra NOT REGEXP '(VIRTUAL|STORED) GENERATED'
    ORDER BY c.table_name, c.ordinal_position`,
    [database],
  );
  const tables = new Map<string, string[]>();
  for (const { t, c } of rows) tables.set(t, [...(tables.get(t) ?? []), c]);
  return tables;
}

/**
 * MySQL has no `CREATE DATABASE ... TEMPLATE`: a copy re-creates each table from its own
 * `SHOW CREATE TABLE` (keys, foreign keys and defaults included) and copies its rows. Views,
 * routines and triggers are not copied.
 */
async function copy(admin: Connection, from: string, to: string): Promise<void> {
  const tables = await tablesOf(admin, from);
  await admin.query(`CREATE DATABASE ${quote(to)}`);
  // Tables may reference each other in any order; the checks are restored afterwards.
  await admin.query('SET foreign_key_checks = 0');
  try {
    await admin.query(`USE ${quote(to)}`);
    for (const [table, columns] of tables) {
      const [shownRows] = await admin.query<RowDataPacket[]>(
        `SHOW CREATE TABLE ${quote(from)}.${quote(table)}`,
      );
      const create: unknown = shownRows[0]?.['Create Table'];
      if (typeof create !== 'string')
        throw new Error(`Cannot read the definition of table ${table}`);
      await admin.query(create);
      const names = columns.map(quote).join(', ');
      await admin.query(
        `INSERT INTO ${quote(to)}.${quote(table)} (${names}) SELECT ${names} FROM ${quote(from)}.${quote(table)}`,
      );
    }
  } finally {
    await admin.query('SET foreign_key_checks = 1');
  }
}

/** The operations MySQL needs to isolate databases by creating and copying schemas. */
export const mysqlIsolationSpec: IsolationSpec<Connection> = {
  adminUrl: (url) => databaseUrl(url, ''),
  databaseUrl,
  async check(admin) {
    const [versions] =
      await admin.query<({ v: string } & RowDataPacket)[]>('SELECT VERSION() AS v');
    if (Number.parseInt(versions[0]?.v ?? '0', 10) < minimumMajor)
      throw new TinfraError('isolation_unsupported', 'Isolating a database needs MySQL 8 or later');
  },
  async createTemplate(admin, name) {
    await admin.query(`CREATE DATABASE ${quote(name)}`);
  },
  copy,
  async drop(admin, name) {
    await admin.query(`DROP DATABASE IF EXISTS ${quote(name)}`);
  },
  async list(admin, prefix) {
    // LEFT, not LIKE: the underscores of a prefix would be wildcards.
    const [rows] = await admin.query<({ n: string } & RowDataPacket)[]>(
      `SELECT schema_name AS n FROM information_schema.schemata
      WHERE LEFT(schema_name, CHAR_LENGTH(?)) = ? ORDER BY schema_name`,
      [prefix, prefix],
    );
    return rows.map(({ n }) => n);
  },
};
