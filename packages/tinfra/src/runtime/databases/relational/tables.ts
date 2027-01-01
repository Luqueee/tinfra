import { Effect } from 'effect';
import { columnValues, isFields, isRow } from '../schema';
import type { DatabaseSchema, Insert, Key, Row, TableSchema, Where } from '../schema';
import type { RelationalConnection, RelationalDriver, SelectStatement } from './driver';
import type { DatabaseFailure } from './errors';
import { attempt, refuse, session, single } from './open';
import type { Opener, Session } from './open';
import { isSqlDriver, sqlTag } from './sql';
import { viewable } from '../view';
import type { SqlMember } from './sql';

type Names<S> = keyof S & string;

/** The tables whose schema has a primary key, which `get` and `first` need. */
type Keyed<S extends DatabaseSchema> = {
  [T in Names<S>]: S[T]['primaryKey'] extends readonly [] ? never : T;
}[Names<S>];

/** The key of a table; one whose key columns are not known by type is checked at run time only. */
type DeclaredKey<T extends TableSchema> = number extends T['primaryKey']['length']
  ? unknown
  : Key<T>;

/**
 * A name typed as a union takes only a value that suits every table it may be, so it cannot take
 * the key or the row of another table.
 */
type KeyOf<S extends DatabaseSchema, T extends keyof S> = (
  T extends unknown ? (key: DeclaredKey<S[T]>) => void : never
) extends (key: infer K) => void
  ? K
  : never;
type InsertOf<S extends DatabaseSchema, T extends keyof S> = (
  T extends unknown ? (values: Insert<S[T]>) => void : never
) extends (values: infer V) => void
  ? V
  : never;

/** Table helpers for scalar lookups and simple inserts; anything richer is SQL. */
export interface Tables<S extends DatabaseSchema> {
  /** The row with this whole primary key, or `undefined`. */
  get<const T extends Keyed<S>>(table: T, key: KeyOf<S, T>): Promise<Row<S[T]> | undefined>;
  /** The match with the lowest primary key, or `undefined`. */
  first<const T extends Keyed<S>>(table: T, where?: Where<S[T]>): Promise<Row<S[T]> | undefined>;
  /** The only match; rejects when there is none or more than one. */
  one<const T extends Names<S>>(table: T, where?: Where<S[T]>): Promise<Row<S[T]>>;
  /** Every match, in ascending primary key order where the table has one. */
  find<const T extends Names<S>>(table: T, where?: Where<S[T]>): Promise<readonly Row<S[T]>[]>;
  count<const T extends Names<S>>(table: T, where?: Where<S[T]>): Promise<number>;
  /** The stored row, including what the database filled in. */
  insert<const T extends Names<S>>(table: T, values: InsertOf<S, T>): Promise<Row<S[T]>>;
}

export function tableOf<S extends DatabaseSchema, T extends keyof S & string>(
  schema: S,
  name: T,
): Effect.Effect<S[T], DatabaseFailure> {
  return Object.hasOwn(schema, name)
    ? Effect.succeed(schema[name])
    : refuse(`Unknown table: ${name}`);
}

/** The rows as the schema types them, or the failure that says the schema no longer fits. */
export function checked<T extends TableSchema>(table: T, name: string, rows: readonly unknown[]) {
  const result: Row<T>[] = [];
  for (const row of rows) {
    if (!isRow(table, row))
      return refuse(`Table ${name}: generated schema is probably stale; run tinfra introspect`);
    result.push(row);
  }
  return Effect.succeed(result);
}

const columnOf = (table: TableSchema, name: string) =>
  Object.hasOwn(table.columns, name) ? table.columns[name] : undefined;

/** Whether a value that is not null can be compared with, or stored in, a column of its type. */
const fits = (type: keyof typeof columnValues, value: unknown) =>
  columnValues[type](value) &&
  (type !== 'number' || Number.isFinite(value)) &&
  (!(value instanceof Date) || !Number.isNaN(value.getTime()));

type Equality = Effect.Effect<Readonly<Record<string, unknown>>, DatabaseFailure>;

/** Equality on comparable columns of the table, with values of their types. */
function filter(table: TableSchema, name: string, where: unknown): Equality {
  if (where === undefined) return Effect.succeed({});
  if (!isFields(where)) return refuse(`Invalid filter for table ${name}`);
  for (const [field, value] of Object.entries(where)) {
    const column = columnOf(table, field);
    if (!column || column.type === 'json' || column.type === 'bytes')
      return refuse(`Invalid filter column: ${field}`);
    if (value === null ? !column.nullable : !fits(column.type, value))
      return refuse(`Invalid filter value for column ${field} of table ${name}`);
  }
  return Effect.succeed(where);
}

/** The filter that selects exactly the row with this key: every key column and nothing else. */
function keyFilter(table: TableSchema, name: string, key: unknown): Equality {
  const columns = table.primaryKey;
  const [only, ...rest] = columns;
  if (only === undefined) return refuse(`Table ${name} has no primary key`);
  const where: unknown = rest.length === 0 ? { [only]: key } : key;
  if (!isFields(where) || Object.keys(where).length !== columns.length)
    return refuse(`The key of table ${name} is made of ${columns.join(', ')}`);
  const invalid = columns.find((column) => {
    const type = columnOf(table, column)?.type;
    return !type || !Object.hasOwn(where, column) || !fits(type, where[column]);
  });
  return invalid === undefined
    ? Effect.succeed(where)
    : refuse(`Invalid primary key column ${invalid} for table ${name}`);
}

function insertValues(table: TableSchema, values: unknown) {
  if (!isFields(values)) return refuse('Invalid values');
  const set: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values)) {
    const column = columnOf(table, name);
    if (!column || column.generated) return refuse(`Invalid insert column: ${name}`);
    if (value === undefined) continue;
    // `null` goes to the database, whose constraint names the failure.
    if (value !== null && !fits(column.type, value))
      return refuse(`Invalid insert value for column ${name}`);
    set[name] = value;
  }
  return Effect.succeed(set);
}

/** Selects from one table of the schema and checks the rows. */
function select<S extends DatabaseSchema, T extends Names<S>>(
  opened: Session<RelationalConnection>,
  schema: S,
  name: T,
  selection: (definition: S[T]) => Effect.Effect<Omit<SelectStatement, 'table'>, DatabaseFailure>,
) {
  return opened.run((connection) =>
    Effect.gen(function* () {
      const definition = yield* tableOf(schema, name);
      const statement = yield* selection(definition);
      const rows = yield* attempt(() => connection.select({ table: name, ...statement }));
      return yield* checked(definition, name, rows);
    }),
  );
}

/** A filtered selection with the order and limit of one helper. */
const matching = (
  definition: TableSchema,
  name: string,
  where: unknown,
  order: { readonly orderBy: readonly string[]; readonly limit?: number },
) => filter(definition, name, where).pipe(Effect.map((equal) => ({ where: equal, ...order })));

function reads<S extends DatabaseSchema>(
  opened: Session<RelationalConnection>,
  schema: S,
): Omit<Tables<S>, 'insert'> {
  return {
    get: async (table, key) => {
      const rows = await select(opened, schema, table, (definition) =>
        keyFilter(definition, table, key).pipe(
          Effect.map((where) => ({ where, orderBy: [], limit: 1 })),
        ),
      );
      return rows[0];
    },
    first: async (table, where) => {
      const rows = await select(opened, schema, table, (definition) =>
        definition.primaryKey.length
          ? matching(definition, table, where, { orderBy: definition.primaryKey, limit: 1 })
          : refuse(`Table ${table} has no primary key`),
      );
      return rows[0];
    },
    one: async (table, where) => {
      // Two matches are enough to refuse, so one statement never reads more.
      const rows = await select(opened, schema, table, (definition) =>
        matching(definition, table, where, { orderBy: [], limit: 2 }),
      );
      return single(rows, `row of ${table}`, where);
    },
    find: (table, where) =>
      select(opened, schema, table, (definition) =>
        matching(definition, table, where, { orderBy: definition.primaryKey }),
      ),
    count: (table, where) =>
      opened.run((connection) =>
        Effect.gen(function* () {
          const equal = yield* filter(yield* tableOf(schema, table), table, where);
          return yield* attempt(() => connection.count({ table, where: equal }));
        }),
      ),
  };
}

function writes<S extends DatabaseSchema>(
  opened: Session<RelationalConnection>,
  schema: S,
): Pick<Tables<S>, 'insert'> {
  return {
    insert: (table, values) =>
      opened.run((connection) =>
        Effect.gen(function* () {
          const definition = yield* tableOf(schema, table);
          const set = yield* insertValues(definition, values);
          const stored = yield* attempt(() => connection.insert({ table, values: set }));
          const [row] = yield* checked(definition, table, stored === undefined ? [] : [stored]);
          return row ?? (yield* refuse(`Insert into ${table} returned no row`));
        }),
      ),
  };
}

const helpers = <S extends DatabaseSchema>(opened: Session<RelationalConnection>, schema: S) => ({
  ...reads(opened, schema),
  ...writes(opened, schema),
  [Symbol.asyncDispose]: () => opened[Symbol.asyncDispose](),
});

/**
 * Opens a database: the table helpers of its generated schema and, when the driver proves the
 * capability, the `sql` tag, over one connection. Without a schema there are no table helpers.
 *
 * @param options - `signal` cancels what is in flight and closes the connection.
 */
export function relationalClient<D extends RelationalDriver, const S extends DatabaseSchema>(
  driver: D,
  outputs: Readonly<Record<string, string>>,
  options: { readonly schema: S; readonly signal: AbortSignal },
): Promise<Tables<S> & SqlMember<D> & AsyncDisposable>;
export function relationalClient<D extends RelationalDriver>(
  driver: D,
  outputs: Readonly<Record<string, string>>,
  options: { readonly signal: AbortSignal },
): Promise<SqlMember<D> & AsyncDisposable>;
export function relationalClient(
  driver: RelationalDriver,
  outputs: Readonly<Record<string, string>>,
  options: { readonly schema?: DatabaseSchema; readonly signal: AbortSignal },
): Promise<unknown> {
  return relationalClientWith(session, driver, outputs, options);
}

/** {@link relationalClient} with the way its connection is opened. */
export async function relationalClientWith(
  opener: Opener,
  driver: RelationalDriver,
  outputs: Readonly<Record<string, string>>,
  { schema = {}, signal }: { readonly schema?: DatabaseSchema; readonly signal: AbortSignal },
): Promise<unknown> {
  if (!isSqlDriver(driver))
    return viewable(await opener(driver, outputs, signal), (own) => helpers(own, schema));
  return viewable(await opener(driver, outputs, signal), (own) => ({
    ...helpers(own, schema),
    sql: sqlTag(own, driver.sqlRows),
  }));
}
