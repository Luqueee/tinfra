import type { ColumnSchema, DatabaseSchema, TableSchema } from '../../databases';

const OPENING = 'export const schema = ';
const CLOSING = ' as const satisfies DatabaseSchema;';

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTable(value: unknown): boolean {
  if (!isObject(value)) return false;
  const columns: unknown = Reflect.get(value, 'columns');
  return (
    isObject(columns) &&
    Object.values(columns).every(isObject) &&
    Array.isArray(Reflect.get(value, 'primaryKey'))
  );
}

function isSchema(value: unknown): value is DatabaseSchema {
  return isObject(value) && Object.values(value).every(isTable);
}

/** The schema a generated file holds, read as data: a stale file is never executed. */
function written(text: string): DatabaseSchema | undefined {
  const from = text.indexOf(OPENING);
  const to = text.lastIndexOf(CLOSING);
  if (from < 0 || to < from) return undefined;
  try {
    const value: unknown = JSON.parse(text.slice(from + OPENING.length, to));
    return isSchema(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

const own = <A>(record: Readonly<Record<string, A>>, key: string): A | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

const names = (before: object, after: object) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].toSorted();

function columnDrift(at: string, before?: ColumnSchema, after?: ColumnSchema): readonly string[] {
  if (!before) return [`${at}: column added`];
  if (!after) return [`${at}: column removed`];
  return (['type', 'nullable', 'default', 'generated'] as const).flatMap((property) => {
    const was = String(before[property] ?? false);
    const is = String(after[property] ?? false);
    return was === is ? [] : [`${at}: ${property} ${was} -> ${is}`];
  });
}

function tableDrift(table: string, before?: TableSchema, after?: TableSchema): readonly string[] {
  if (!before) return [`${table}: table added`];
  if (!after) return [`${table}: table removed`];
  const columns = names(before.columns, after.columns).flatMap((column) =>
    columnDrift(`${table}.${column}`, own(before.columns, column), own(after.columns, column)),
  );
  const was = before.primaryKey.join(', ');
  const is = after.primaryKey.join(', ');
  return was === is ? columns : [...columns, `${table}: primary key (${was}) -> (${is})`];
}

/**
 * What differs between the generated file and the schema just read, by table and column. Names and
 * column properties only: no rows, and nothing of the file that is not one of those.
 *
 * @param previous - The text of the file that no longer matches, if there is one.
 * @param schema - What introspection read.
 */
export function driftOf(previous: string | undefined, schema: DatabaseSchema): readonly string[] {
  if (previous === undefined) return ['the file does not exist'];
  const old = written(previous);
  if (!old) return ['the file is not one `tinfra introspect` wrote'];
  const changes = names(old, schema).flatMap((table) =>
    tableDrift(table, own(old, table), own(schema, table)),
  );
  return changes.length > 0 ? changes : ['only the order or the layout of the file differs'];
}
