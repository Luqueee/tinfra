import type { StandardSchemaV1 } from '@standard-schema/spec';
import { Effect } from 'effect';
import { isFields } from '../schema';
import type { RelationalConnection, RelationalDriver } from './driver';
import { CardinalityError } from './errors';
import { attempt, refuse, validated } from './open';
import type { Session } from './open';

/** A value the SQL tag binds as a parameter. Exact large integers and decimals travel as strings. */
export type SqlValue = string | number | boolean | Date | Uint8Array | null;

/**
 * What a statement's rows look like before any validation: `named` records keyed by column name,
 * checked for every row, or `unknown` when the driver promises nothing.
 */
export type SqlRows = 'named' | 'unknown';

export type NamedRow = Readonly<Record<string, unknown>>;

export interface SqlConnection extends RelationalConnection {
  /**
   * Runs the one statement written around the values and gives back its rows, or none for a
   * statement that returns no rows. Values are bound by the technology's own parameters.
   *
   * @param text - The pieces of the statement; a value goes between each two of them.
   */
  sql(text: readonly string[], values: readonly SqlValue[]): Promise<readonly unknown[]>;
}

/** The optional SQL capability of a relational driver. */
export interface SqlDriver<Rows extends SqlRows = SqlRows> extends RelationalDriver {
  readonly sqlRows: Rows;
  connect(
    outputs: Readonly<Record<string, string>>,
    options: { readonly signal: AbortSignal },
  ): Promise<SqlConnection>;
}

export const isSqlDriver = (driver: RelationalDriver): driver is SqlDriver => 'sqlRows' in driver;

type Tag<Result> = (text: TemplateStringsArray, ...values: readonly SqlValue[]) => Promise<Result>;

/** `sql.one`: exactly one returned row, validated when a schema is given. */
export interface SqlOne<Raw> extends Tag<Raw> {
  <S extends StandardSchemaV1>(schema: S): Tag<StandardSchemaV1.InferOutput<S>>;
}

/** The SQL template tag. A schema validates every returned row and types the result. */
export interface Sql<Raw = unknown> extends Tag<readonly Raw[]> {
  <S extends StandardSchemaV1>(schema: S): Tag<readonly StandardSchemaV1.InferOutput<S>[]>;
  readonly one: SqlOne<Raw>;
}

/** The `sql` member a client has when the type of its driver proves the capability. */
export type SqlMember<D extends RelationalDriver> =
  D extends SqlDriver<infer Rows>
    ? { readonly sql: Sql<[Rows] extends ['named'] ? NamedRow : unknown> }
    : object;

interface Statement {
  readonly one: boolean;
  readonly named: boolean;
  readonly schema?: StandardSchemaV1;
}

const isParameter = (value: unknown): value is SqlValue =>
  value === null ||
  typeof value === 'string' ||
  typeof value === 'boolean' ||
  value instanceof Uint8Array ||
  (value instanceof Date && !Number.isNaN(value.getTime())) ||
  Number.isFinite(value);

const isTemplate = (text: unknown, values: number): text is readonly string[] =>
  Array.isArray(text) &&
  'raw' in text &&
  text.length === values + 1 &&
  text.every((piece) => typeof piece === 'string');

/** Refuses what is not the template tag with bindable values, before anything is sent. */
function statementOf(text: unknown, values: readonly unknown[]) {
  if (!isTemplate(text, values.length))
    return refuse('sql is a template tag: write sql`...`, not sql("...")');
  if (!values.every(isParameter))
    return refuse(
      `Parameter ${values.findIndex((value) => !isParameter(value)) + 1} of the statement is not a string, finite number, boolean, valid Date, bytes or null`,
    );
  return Effect.succeed({ text, values });
}

/** Holds the returned rows to what the statement promises: their number, then their shape. */
function checkRows(rows: readonly unknown[], { one, named }: Statement) {
  if (one && rows.length !== 1)
    return Effect.fail(
      new CardinalityError(
        rows.length === 0 ? 'no_match' : 'multiple_matches',
        `The statement returned ${rows.length} rows instead of one`,
      ),
    );
  const unnamed = named ? rows.findIndex((row) => !isFields(row)) : -1;
  return unnamed < 0
    ? Effect.succeed(rows)
    : refuse(`Row ${unnamed + 1} of the statement is not an object with names`);
}

/**
 * Every row is validated, one at a time, and the first that does not match, in order, is the one
 * reported: all rows are given back or none.
 */
const validateRows = (schema: StandardSchemaV1, rows: readonly unknown[]) =>
  Effect.forEach(rows, (row, index) =>
    Effect.result(validated(schema, row, `Row ${index + 1}`)),
  ).pipe(Effect.flatMap((results) => Effect.forEach(results, Effect.fromResult)));

function read(
  session: Session<SqlConnection>,
  statement: Statement,
  text: unknown,
  values: readonly unknown[],
) {
  return session.run((connection) =>
    Effect.gen(function* () {
      const sent = yield* statementOf(text, values);
      const returned = yield* attempt(() => connection.sql(sent.text, sent.values));
      const rows = yield* checkRows(returned, statement);
      const { schema } = statement;
      const result = schema ? yield* validateRows(schema, rows) : rows;
      return statement.one ? result[0] : result;
    }),
  );
}

const isSchema = (value: unknown): value is StandardSchemaV1 =>
  (typeof value === 'object' || typeof value === 'function') &&
  value !== null &&
  '~standard' in value;

/** The `sql` tag of a client on its connection. */
export function sqlTag<Raw>(session: Session<SqlConnection>, rows: SqlRows): Sql<Raw>;
export function sqlTag(session: Session<SqlConnection>, rows: SqlRows): unknown {
  const named = rows === 'named';
  const tag =
    (one: boolean) =>
    (first: unknown, ...values: unknown[]) =>
      isSchema(first)
        ? (text: unknown, ...bound: unknown[]) =>
            read(session, { one, named, schema: first }, text, bound)
        : read(session, { one, named }, first, values);
  return Object.assign(tag(false), { one: tag(true) });
}
