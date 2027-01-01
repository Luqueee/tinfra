import { Effect } from 'effect';
import { isFields } from '../schema';
import type { DatabaseFailure } from '../relational/errors';
import { attempt, refuse, single, step } from '../relational/open';
import type { Session } from '../relational/open';
import type { Document, DocumentConnection, DocumentFilter, DocumentSchemas } from './driver';
import { checkIdentity, isScalarId, prepare, readOne } from './validation';

const checkCollection = (name: unknown) =>
  typeof name === 'string' && name.length > 0 && !name.startsWith('system.') && !/[$\0]/.test(name)
    ? Effect.void
    : refuse('A collection must be a non-empty string without "$", NUL or a "system." prefix');

function checkFilter(connection: DocumentConnection, filter: unknown) {
  if (filter === undefined) return Effect.succeed({});
  if (!isFields(filter)) return refuse('A filter must be an object');
  for (const [field, value] of Object.entries(filter)) {
    if (field.length === 0 || field.startsWith('$') || /[.\0]/.test(field))
      return refuse(`A filter compares top-level fields by equality; "${field}" is not one`);
    if (value !== null && !isScalarId(value) && !connection.identifies(value))
      return refuse(
        `The filter value of "${field}" must be a string, number, boolean, null or identity`,
      );
  }
  return Effect.succeed(filter);
}

/** With schemas, their collections are the only ones there are. */
const known = (schemas: DocumentSchemas | undefined, collection: string) =>
  schemas && !Object.hasOwn(schemas, collection)
    ? refuse(`Unknown collection: ${collection}`)
    : checkCollection(collection);

/** Runs one command on a collection that the client has, with a filter it accepts. */
function runner(opened: Session<DocumentConnection>, schemas: DocumentSchemas | undefined) {
  return <A>(
    collection: string,
    filter: unknown,
    command: (
      connection: DocumentConnection,
      query: DocumentFilter<unknown>,
    ) => Effect.Effect<A, DatabaseFailure>,
  ) =>
    opened.run((connection) =>
      Effect.gen(function* () {
        yield* known(schemas, collection);
        const query = yield* checkFilter(connection, filter);
        return yield* command(connection, query);
      }),
    );
}

export function commands(opened: Session<DocumentConnection>, schemas?: DocumentSchemas) {
  const run = runner(opened, schemas);
  const read = (collection: string, stored: Document) =>
    readOne(schemas?.[collection], collection, stored);
  /** The matches, validated one at a time. */
  const matches = (
    connection: DocumentConnection,
    collection: string,
    query: DocumentFilter<unknown>,
    limit?: number,
  ) =>
    attempt(() => connection.find(collection, query, limit)).pipe(
      Effect.flatMap((found) => Effect.forEach(found, (stored) => read(collection, stored))),
    );
  return {
    find: (collection: string, filter?: unknown) =>
      run(collection, filter, (connection, query) => matches(connection, collection, query)),
    first: (collection: string, filter?: unknown) =>
      run(collection, filter, (connection, query) =>
        matches(connection, collection, query, 1).pipe(Effect.map(([found]) => found)),
      ),
    one: (collection: string, filter?: unknown) =>
      run(collection, filter, (connection, query) =>
        attempt(() => connection.find(collection, query, 2)).pipe(
          Effect.flatMap((found) => step(() => single(found, `document of ${collection}`, filter))),
          Effect.flatMap((only) => read(collection, only)),
        ),
      ),
    get: (collection: string, id: unknown) =>
      run(collection, undefined, (connection) =>
        step(() => checkIdentity(connection, id, 'The argument of get')).pipe(
          Effect.andThen(matches(connection, collection, { _id: id }, 1)),
          Effect.map(([found]) => found),
        ),
      ),
    count: (collection: string, filter?: unknown) =>
      run(collection, filter, (connection, query) =>
        attempt(() => connection.count(collection, query)),
      ),
    insert: (collection: string, document: unknown) =>
      run(collection, undefined, (connection) =>
        prepare(connection, schemas?.[collection], collection, document).pipe(
          Effect.flatMap((written) => attempt(() => connection.insert(collection, written))),
          Effect.flatMap((stored) => read(collection, stored)),
        ),
      ),
  };
}
