/** The kinds of value a column holds in TypeScript, whatever its database type is. */
export type ColumnType = 'string' | 'number' | 'boolean' | 'json' | 'date' | 'bytes';

/** One column of a table. */
export interface ColumnSchema {
  readonly type: ColumnType;
  /** Whether the column accepts `NULL`, so its value is `T | null`. */
  readonly nullable: boolean;
  /** The database fills the column when an insert omits it (default, serial, identity). */
  readonly default?: boolean;
  /** The database always computes the column (generated expression, `GENERATED ALWAYS` identity): inserts cannot set it. */
  readonly generated?: boolean;
}

/** One table: its columns by name and the columns of its primary key, in key order. */
export interface TableSchema {
  readonly columns: Readonly<Record<string, ColumnSchema>>;
  readonly primaryKey: readonly string[];
}

/** The tables of a database by name; what introspection reads and generation writes. */
export type DatabaseSchema = Readonly<Record<string, TableSchema>>;

type ValueOf<C extends ColumnSchema> = {
  string: string;
  number: number;
  boolean: boolean;
  json: unknown;
  date: Date;
  bytes: Uint8Array;
}[C['type']];

/**
 * The row type of a table: one property per column, `null` where the column is nullable.
 *
 * @typeParam T - A table of a {@link DatabaseSchema}, usually `typeof schema.users` of a generated file.
 */
export type Row<T extends TableSchema> = {
  readonly [K in keyof T['columns']]: T['columns'][K]['nullable'] extends true
    ? ValueOf<T['columns'][K]> | null
    : ValueOf<T['columns'][K]>;
};

type InsertMode<C extends ColumnSchema> = C extends { readonly generated: true }
  ? 'never'
  : C extends { readonly default: true } | { readonly nullable: true }
    ? 'optional'
    : 'required';

/**
 * The values of an insert: columns that need one are required; nullable columns and columns with a
 * database default may be omitted; columns the database always generates are not accepted.
 */
export type Insert<T extends TableSchema> = {
  readonly [
    K in keyof T['columns'] as InsertMode<T['columns'][K]> extends 'required' ? K : never
  ]: Row<T>[K];
} & {
  readonly [
    K in keyof T['columns'] as InsertMode<T['columns'][K]> extends 'optional' ? K : never
  ]?: Row<T>[K];
};

type Comparable = 'string' | 'number' | 'boolean' | 'date';

/**
 * Equality filter of a table: columns and the value each must have (`null` matches `NULL`).
 * `json` and `bytes` columns cannot be compared and are not offered.
 */
export type Where<T extends TableSchema> = {
  readonly [
    K in keyof T['columns'] as T['columns'][K]['type'] extends Comparable ? K : never
  ]?: Row<T>[K & keyof Row<T>];
};

/** The primary key of a table: the value of a single-column key, or an object of its columns. */
export type Key<T extends TableSchema> = T['primaryKey'] extends readonly [infer K]
  ? K extends keyof Row<T>
    ? Row<T>[K]
    : never
  : Pick<Row<T>, T['primaryKey'][number] & keyof Row<T>>;

/**
 * Whether `value` is an object written as fields. A `Map`, a `Set` or a `Date` has none of its
 * content as fields, so taken as a filter it would match everything.
 */
export const isFields = (value: unknown): value is Record<string, unknown> =>
  Object.prototype.toString.call(value) === '[object Object]';

/** Whether a value that is not null has the runtime type of a column. */
export const columnValues = {
  string: (v: unknown) => typeof v === 'string',
  number: (v: unknown) => typeof v === 'number',
  boolean: (v: unknown) => typeof v === 'boolean',
  date: (v: unknown) => v instanceof Date,
  bytes: (v: unknown) => v instanceof Uint8Array,
  json: () => true,
} satisfies Record<ColumnType, (value: unknown) => boolean>;

/**
 * Whether `value` has the shape the table declares: every column present with a value of its type,
 * `null` only where it is nullable. A guard, not a conversion: it is how a client tells a row it
 * can trust from a stale schema.
 *
 * @param table - The table of the generated schema.
 * @param value - A row as the driver returned it.
 * @returns `true` when `value` is a `Row<T>`.
 */
export function isRow<T extends TableSchema>(table: T, value: unknown): value is Row<T> {
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(table.columns).every(([name, column]) => {
    if (!Object.hasOwn(value, name)) return false;
    const cell: unknown = Reflect.get(value, name);
    return cell === null ? column.nullable : columnValues[column.type](cell);
  });
}
