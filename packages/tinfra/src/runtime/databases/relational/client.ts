import { Effect, Exit, Scope } from 'effect';
import type { RelationalClient } from '../model';
import type { DatabaseSchema, TableSchema } from '../schema';
import type { RelationalConnection, RelationalDriver } from './driver';
import type { DatabaseFailure } from './errors';
import { attempt, open, refuse, settle } from './open';
import { checked, tableOf } from './tables';

function comparable(table: TableSchema, name: string): boolean {
  const column = Object.hasOwn(table.columns, name) ? table.columns[name] : undefined;
  return column !== undefined && column.type !== 'json' && column.type !== 'bytes';
}

function filter(table: TableSchema, where: unknown) {
  if (where === undefined) return Effect.succeed({});
  if (typeof where !== 'object' || where === null) return refuse('Invalid filter');
  const equal: Record<string, unknown> = {};
  const entries: [string, unknown][] = Object.entries(where);
  for (const [name, value] of entries) {
    if (!comparable(table, name)) return refuse(`Invalid filter column: ${name}`);
    if (value !== undefined) equal[name] = value;
  }
  return Effect.succeed(equal);
}

function keyFilter(table: TableSchema, name: string, key: unknown) {
  const [only, ...rest] = table.primaryKey;
  if (only === undefined) return refuse(`Table ${name} has no primary key`);
  if (rest.length === 0) return Effect.succeed({ [only]: key });
  const equal: Record<string, unknown> = {};
  for (const column of table.primaryKey) {
    if (
      typeof key !== 'object' ||
      key === null ||
      !Object.hasOwn(key, column) ||
      Reflect.get(key, column) === undefined
    )
      return refuse(`Missing primary key column ${column} for table ${name}`);
    equal[column] = Reflect.get(key, column);
  }
  return Effect.succeed(equal);
}

function insertValues(table: TableSchema, values: unknown) {
  if (typeof values !== 'object' || values === null) return refuse('Invalid values');
  const set: Record<string, unknown> = {};
  const entries: [string, unknown][] = Object.entries(values);
  for (const [name, value] of entries) {
    const column = Object.hasOwn(table.columns, name) ? table.columns[name] : undefined;
    if (!column || column.generated) return refuse(`Invalid insert column: ${name}`);
    if (value !== undefined) set[name] = value;
  }
  return Effect.succeed(set);
}

type Reads<S extends DatabaseSchema> = Pick<RelationalClient<S>, 'get' | 'find' | 'count'>;

function reads<S extends DatabaseSchema>(connection: RelationalConnection, schema: S): Reads<S> {
  return {
    get: (table, key) =>
      settle(
        Effect.gen(function* () {
          const definition = yield* tableOf(schema, table);
          const where = yield* keyFilter(definition, table, key);
          const rows = yield* attempt(() =>
            connection.select({ table, where, orderBy: [], limit: 1 }),
          );
          return (yield* checked(definition, table, rows))[0];
        }),
      ),
    find: (table, filterBy) =>
      settle(
        Effect.gen(function* () {
          const definition = yield* tableOf(schema, table);
          const where = yield* filter(definition, filterBy);
          const rows = yield* attempt(() =>
            connection.select({ table, where, orderBy: definition.primaryKey }),
          );
          return yield* checked(definition, table, rows);
        }),
      ),
    count: (table, filterBy) =>
      settle(
        Effect.gen(function* () {
          const definition = yield* tableOf(schema, table);
          const where = yield* filter(definition, filterBy);
          return yield* attempt(() => connection.count({ table, where }));
        }),
      ),
  };
}

function writes<S extends DatabaseSchema>(
  connection: RelationalConnection,
  schema: S,
): Pick<RelationalClient<S>, 'insert'> {
  return {
    insert: (table, values) =>
      settle(
        Effect.gen(function* () {
          const definition = yield* tableOf(schema, table);
          const set = yield* insertValues(definition, values);
          const stored = yield* attempt(() => connection.insert({ table, values: set }));
          const [row] = yield* checked(definition, table, [stored]);
          return row ?? (yield* refuse(`Insert into ${table} returned no row`));
        }),
      ),
  };
}

/**
 * Opens typed access to a database through its driver.
 *
 * @typeParam S - The generated schema type.
 * @param driver - The technology of the database.
 * @param outputs - The outputs of the acquired resource, such as `url`.
 * @param schema - The generated table and column definitions.
 * @returns A connected client; disposing it closes the connection.
 * @throws If the driver cannot connect; the message is the driver's.
 * @remarks Everything that does not depend on the technology is checked here, before the driver
 * is called: tables, filter columns, keys and the shape of every row returned.
 */
export async function relationalClient<S extends DatabaseSchema>(
  driver: RelationalDriver,
  outputs: Readonly<Record<string, string>>,
  schema: S,
): Promise<RelationalClient<S>> {
  const scope = Effect.runSync(Scope.make());
  const failures: DatabaseFailure[] = [];
  const connection = await settle(
    Scope.provide(
      open(driver, outputs, new AbortController().signal, (error) => failures.push(error)),
      scope,
    ),
  );
  let disposed = false;
  return {
    ...reads(connection, schema),
    ...writes(connection, schema),
    async [Symbol.asyncDispose]() {
      if (disposed) return;
      disposed = true;
      await settle(Scope.close(scope, Exit.void));
      const [failure] = failures;
      if (failure) throw failure;
    },
  };
}
