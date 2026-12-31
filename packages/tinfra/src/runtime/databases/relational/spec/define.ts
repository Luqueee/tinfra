import { ConstraintViolation } from '../errors';
import type { RelationalConnection, RelationalDriver } from '../driver';
import type { SqlDriver, SqlRows } from '../sql';
import type { RelationalDriverSpec } from './model';
import { countQuery, insertQuery, selectQuery } from './sql';

/**
 * Turns the spec of a technology into the driver the client uses.
 *
 * @typeParam Conn - The native connection of the technology.
 * @param spec - What the technology provides.
 * @returns A driver whose connections build statements from the dialect and close once.
 * @remarks A broken integrity rule fails with a {@link ConstraintViolation}; every other failure
 * keeps the message of the technology.
 */
export function defineRelationalDriver<Conn>(spec: RelationalDriverSpec<Conn>): RelationalDriver {
  return {
    async connect(outputs, options) {
      return relationalConnection(spec, await spec.connect(outputs, options));
    },
  };
}

/**
 * The driver of a spec whose technology also runs SQL.
 *
 * @param rows - `named` only when `query` returns a record keyed by column name for every row.
 */
export function defineSqlDriver<Conn, Rows extends SqlRows>(
  spec: RelationalDriverSpec<Conn>,
  rows: Rows,
): SqlDriver<Rows> {
  return {
    sqlRows: rows,
    async connect(outputs, options) {
      const native = await spec.connect(outputs, options);
      return {
        ...relationalConnection(spec, native),
        sql: (text, values) =>
          spec.query(native, {
            // A statement may name no table, so no constraint of one is translated.
            text: text.reduce(
              (built, piece, index) => built + spec.dialect.placeholder(index) + piece,
            ),
            values,
          }),
      };
    },
  };
}

function relationalConnection<Conn>(
  spec: RelationalDriverSpec<Conn>,
  native: Conn,
): RelationalConnection {
  let closing: Promise<void> | undefined;
  const guard = async <A>(table: string, operation: () => Promise<A>) => {
    try {
      return await operation();
    } catch (cause) {
      const info = spec.constraint?.(cause);
      throw info ? new ConstraintViolation(info.kind, table, info.column, cause) : cause;
    }
  };
  const run = (table: string, query: Parameters<typeof spec.query>[1]) =>
    guard(table, () => spec.query(native, query));
  return {
    catalog: () => spec.catalog(native),
    select: (statement) => run(statement.table, selectQuery(spec.dialect, statement)),
    async count(statement) {
      const [row] = await run(statement.table, countQuery(spec.dialect, statement));
      const count = Number(Reflect.get(Object(row), 'count'));
      if (!Number.isInteger(count)) throw new Error(`Count failed for table ${statement.table}`);
      return count;
    },
    async insert(statement) {
      const custom = spec.insert;
      if (custom) return guard(statement.table, () => custom(native, statement));
      return (await run(statement.table, insertQuery(spec.dialect, statement)))[0];
    },
    async [Symbol.asyncDispose]() {
      // Every caller waits for the one close; only the first hears of its failure.
      if (closing) return closing.catch(() => undefined);
      closing = spec.close(native);
      await closing;
    },
  };
}
