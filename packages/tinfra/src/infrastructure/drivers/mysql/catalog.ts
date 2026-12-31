import type { ColumnType, DatabaseSchema } from '../../../runtime/databases';
import type { Connection, RowDataPacket } from 'mysql2/promise';

type Column = {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
  extra: string;
};
type Key = { table_name: string; column_name: string };
type Tables = Map<
  string,
  {
    columns: Map<string, { type: ColumnType; nullable: boolean; default?: true; generated?: true }>;
    primaryKey: string[];
  }
>;

function columnType(type: string): ColumnType {
  if (['tinyint', 'smallint', 'mediumint', 'int', 'float', 'double', 'year'].includes(type))
    return 'number';
  if (type === 'json') return 'json';
  if (['date', 'datetime', 'timestamp'].includes(type)) return 'date';
  if (['binary', 'varbinary', 'tinyblob', 'blob', 'mediumblob', 'longblob'].includes(type))
    return 'bytes';
  // bigint and decimal travel as strings (see the connection options); unknown types stay text.
  return 'string';
}

/** A virtual or stored generated column cannot be set; `DEFAULT_GENERATED` can be omitted. */
const isGenerated = (extra: string) => /(VIRTUAL|STORED) GENERATED/.test(extra);

function addColumn(tables: Tables, column: Column): void {
  let table = tables.get(column.table_name);
  if (!table) {
    table = { columns: new Map(), primaryKey: [] };
    tables.set(column.table_name, table);
  }
  const hasDefault =
    column.column_default !== null ||
    column.extra.includes('auto_increment') ||
    column.extra.includes('DEFAULT_GENERATED');
  table.columns.set(column.column_name, {
    type: columnType(column.data_type),
    nullable: column.is_nullable === 'YES',
    ...(isGenerated(column.extra)
      ? { generated: true as const }
      : hasDefault
        ? { default: true as const }
        : {}),
  });
}

/** Reads base tables, columns and primary keys of the current MySQL database. */
export async function readCatalog(client: Pick<Connection, 'query'>): Promise<DatabaseSchema> {
  const [columns] = await client.query<(Column & RowDataPacket)[]>(
    `SELECT c.table_name AS table_name, c.column_name AS column_name, c.data_type AS data_type,
      c.is_nullable AS is_nullable, c.column_default AS column_default, c.extra AS extra
    FROM information_schema.columns c JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = DATABASE() AND t.table_type = 'BASE TABLE'
    ORDER BY c.table_name, c.column_name`,
  );
  const [keys] = await client.query<(Key & RowDataPacket)[]>(
    `SELECT table_name AS table_name, column_name AS column_name
    FROM information_schema.key_column_usage
    WHERE table_schema = DATABASE() AND constraint_name = 'PRIMARY'
    ORDER BY table_name, ordinal_position`,
  );
  const tables: Tables = new Map();
  for (const column of columns) addColumn(tables, column);
  for (const key of keys) tables.get(key.table_name)?.primaryKey.push(key.column_name);
  return Object.fromEntries(
    [...tables].map(([name, table]) => [
      name,
      { columns: Object.fromEntries(table.columns), primaryKey: table.primaryKey },
    ]),
  );
}

/**
 * The ordered primary key columns of one table of the current database, and which of them
 * `AUTO_INCREMENT` fills.
 */
export async function primaryKey(
  client: Pick<Connection, 'query'>,
  table: string,
): Promise<readonly { readonly name: string; readonly generated: boolean }[]> {
  const [rows] = await client.query<(Key & { extra: string } & RowDataPacket)[]>(
    `SELECT k.column_name AS column_name, c.extra AS extra
    FROM information_schema.key_column_usage k JOIN information_schema.columns c
      ON c.table_schema = k.table_schema AND c.table_name = k.table_name
      AND c.column_name = k.column_name
    WHERE k.table_schema = DATABASE() AND k.table_name = ? AND k.constraint_name = 'PRIMARY'
    ORDER BY k.ordinal_position`,
    [table],
  );
  return rows.map(({ column_name, extra }) => ({
    name: column_name,
    generated: extra.includes('auto_increment'),
  }));
}
