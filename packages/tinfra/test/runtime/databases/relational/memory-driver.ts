import { isDeepStrictEqual } from 'node:util';
import type {
  CountStatement,
  InsertStatement,
  RelationalConnection,
  RelationalDriver,
  SelectStatement,
} from '../../../../src/runtime';
import type { DatabaseSchema } from '../../../../src/protocols';

type Rows = Record<string, readonly Readonly<Record<string, unknown>>[]>;

const matches = (
  row: Readonly<Record<string, unknown>>,
  where: Readonly<Record<string, unknown>>,
) => Object.entries(where).every(([name, value]) => isDeepStrictEqual(row[name], value));

const compare = (x: unknown, y: unknown) => {
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  return String(x) < String(y) ? -1 : 1;
};

const byColumns =
  (columns: readonly string[]) =>
  (a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>) => {
    for (const column of columns) {
      const [x, y] = [a[column], b[column]];
      if (x !== y) return compare(x, y);
    }
    return 0;
  };

/** A driver over plain objects: the second implementation that proves the port. */
export function memoryDriver(
  schema: DatabaseSchema,
  tables: Rows,
  defaults: Record<string, Readonly<Record<string, unknown>>> = {},
) {
  const log = {
    connects: 0,
    closes: 0,
    statements: [] as (SelectStatement | CountStatement | InsertStatement)[],
    failWith: undefined as Error | undefined,
  };
  const find = (table: string, where: Readonly<Record<string, unknown>>) =>
    (tables[table] ?? []).filter((row) => matches(row, where));
  const driver: RelationalDriver = {
    async connect(_outputs, { signal }) {
      signal.throwIfAborted();
      if (log.failWith) throw log.failWith;
      log.connects += 1;
      let open = true;
      const connection: RelationalConnection = {
        catalog: async () => schema,
        async select(statement) {
          log.statements.push(statement);
          const rows = find(statement.table, statement.where);
          const ordered = rows.toSorted(byColumns(statement.orderBy));
          return ordered.slice(0, statement.limit);
        },
        async insert(statement) {
          log.statements.push(statement);
          const row = { ...defaults[statement.table], ...statement.values };
          tables[statement.table] = [...(tables[statement.table] ?? []), row];
          return row;
        },
        async count(statement) {
          log.statements.push(statement);
          return find(statement.table, statement.where).length;
        },
        async [Symbol.asyncDispose]() {
          if (!open) return;
          open = false;
          log.closes += 1;
        },
      };
      return connection;
    },
  };
  return { driver, log };
}
