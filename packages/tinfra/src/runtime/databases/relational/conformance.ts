import { deepStrictEqual, ok, rejects } from 'node:assert/strict';
import { Effect } from 'effect';
import { isFields } from '../schema';
import type { TableSchema } from '../schema';
import type { RelationalConnection, RelationalDriver } from './driver';
import { attempt, open, settle } from './open';
import type { Connector } from './open';
import { isSqlDriver } from './sql';
import type { SqlConnection, SqlDriver } from './sql';

/** What the database under test must already contain. */
export interface RelationalConformanceOptions {
  /** The outputs of the running database, such as `url`. */
  readonly outputs: Readonly<Record<string, string>>;
  /** A table that exists, has a primary key and holds `rows`. */
  readonly table: string;
  /** The columns and primary key the catalog must report for `table`. */
  readonly schema: TableSchema;
  /** Every row of `table`, ordered by its first primary key column; at least two. */
  readonly rows: readonly Readonly<Record<string, unknown>>[];
}

/** One check of the conformance suite. */
export interface RelationalConformanceCheck {
  readonly name: string;
  /** Rejects when the driver breaks the contract. */
  run(): Promise<void>;
}

const shape = (table: TableSchema) => ({
  primaryKey: table.primaryKey,
  columns: Object.fromEntries(
    Object.entries(table.columns).map(([name, { type, nullable }]) => [name, { type, nullable }]),
  ),
});

function connected<C extends RelationalConnection, A>(
  driver: Connector<C>,
  options: RelationalConformanceOptions,
  use: (connection: C, key: string) => Promise<A>,
) {
  const [key] = options.schema.primaryKey;
  if (key === undefined || options.rows.length < 2)
    throw new Error('The fixture needs a primary key and at least two rows');
  return settle(
    Effect.scoped(
      Effect.gen(function* () {
        const connection = yield* open(
          driver,
          options.outputs,
          new AbortController().signal,
          () => {},
        );
        return yield* attempt(() => use(connection, key));
      }),
    ),
  );
}

const check = (name: string, run: RelationalConformanceCheck['run']) => ({ name, run });

function statements(driver: RelationalDriver, options: RelationalConformanceOptions) {
  const { table, rows } = options;
  return [
    check('reads the catalog', () =>
      connected(driver, options, async (connection) => {
        const found = (await connection.catalog())[table];
        ok(found, `The catalog has no table ${table}`);
        deepStrictEqual(shape(found), shape(options.schema));
      }),
    ),
    check('selects rows in order, with a limit', () =>
      connected(driver, options, async (connection, key) => {
        deepStrictEqual(await connection.select({ table, where: {}, orderBy: [key] }), rows);
        deepStrictEqual(
          await connection.select({ table, where: {}, orderBy: [key], limit: 1 }),
          rows.slice(0, 1),
        );
      }),
    ),
    check('filters by equality and by null', () =>
      connected(driver, options, async (connection, key) => {
        const where = { [key]: rows[1]?.[key] };
        deepStrictEqual(await connection.select({ table, where, orderBy: [] }), rows.slice(1, 2));
        const nullable = Object.entries(options.schema.columns).find(
          ([name, { nullable: can }]) => can && rows.some((row) => row[name] === null),
        );
        if (!nullable) return;
        deepStrictEqual(
          await connection.select({ table, where: { [nullable[0]]: null }, orderBy: [key] }),
          rows.filter((row) => row[nullable[0]] === null),
        );
      }),
    ),
    check('counts all rows and matching rows', () =>
      connected(driver, options, async (connection, key) => {
        deepStrictEqual(await connection.count({ table, where: {} }), rows.length);
        deepStrictEqual(await connection.count({ table, where: { [key]: rows[0]?.[key] } }), 1);
      }),
    ),
  ];
}

/** The checks of the SQL capability, on the table of the fixture. */
function sql(driver: SqlDriver, options: RelationalConformanceOptions) {
  const { table, rows } = options;
  const run = (use: (connection: SqlConnection, key: string) => Promise<void>) =>
    connected(driver, options, use);
  return [
    check('binds every value of a statement, whatever text it holds', () =>
      run(async (connection) => {
        for (const value of [`'; DROP TABLE ${table}; --`, `\\' OR 1=1 --`, '$1 ? :name', null]) {
          const [row] = await connection.sql(['SELECT ', ' AS value'], [value]);
          ok(isFields(row));
          deepStrictEqual(Object.values(row), [value]);
        }
      }),
    ),
    check('gives the rows of a statement, and none when nothing matches', () =>
      run(async (connection, key) => {
        const select = [`SELECT * FROM ${table} WHERE ${key} = `, ''];
        const [first] = rows;
        const value = first?.[key];
        ok(typeof value === 'string' || typeof value === 'number', 'The fixture key is a scalar');
        const found = await connection.sql(select, [value]);
        deepStrictEqual(found.length, 1);
        if (driver.sqlRows === 'named') deepStrictEqual({ ...Object(found[0]) }, { ...first });
        deepStrictEqual(
          await connection.sql([`SELECT * FROM ${table} WHERE ${key} <> ${key}`], []),
          [],
        );
      }),
    ),
    check('refuses two statements in one', () =>
      run(async (connection) => {
        await rejects(connection.sql(['SELECT 1; SELECT 2'], []));
      }),
    ),
  ];
}

/**
 * The checks every {@link RelationalDriver} must pass: catalog, ordered and filtered selects, counts,
 * a connection attempt that is already cancelled, and a connection that closes twice.
 *
 * @param driver - The driver under test.
 * @param options - A running database with a known table.
 * @returns Checks to run one by one from your test runner; they need the database in `options`.
 * @example
 * ```ts
 * for (const check of conformance.relational(driver, { outputs, table, schema, rows }))
 *   it(check.name, () => check.run());
 * ```
 */
export function runRelationalDriverConformance(
  driver: RelationalDriver,
  options: RelationalConformanceOptions,
): readonly RelationalConformanceCheck[] {
  return [
    ...statements(driver, options),
    ...(isSqlDriver(driver) ? sql(driver, options) : []),
    {
      name: 'refuses to connect once cancelled',
      run: () => rejects(driver.connect(options.outputs, { signal: AbortSignal.abort() })),
    },
    {
      name: 'closes a connection twice without failing',
      async run() {
        const connection = await driver.connect(options.outputs, {
          signal: new AbortController().signal,
        });
        await connection[Symbol.asyncDispose]();
        await connection[Symbol.asyncDispose]();
      },
    },
  ];
}
