import { deepStrictEqual, ok, rejects } from 'node:assert/strict';
import { Effect } from 'effect';
import type { TableSchema } from '../schema';
import type { RelationalConnection, RelationalDriver } from './driver';
import { attempt, open, settle } from './open';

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

function connected<A>(
  driver: RelationalDriver,
  options: RelationalConformanceOptions,
  use: (connection: RelationalConnection, key: string) => Promise<A>,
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
