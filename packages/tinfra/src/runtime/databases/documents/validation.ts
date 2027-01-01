import { isDeepStrictEqual } from 'node:util';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { Effect } from 'effect';
import { isFields } from '../schema';
import { DatabaseError } from '../relational/errors';
import { step, validated } from '../relational/open';
import type { DocumentConnection, Document } from './driver';
import { keeps, sameDocument } from './equality';
import { cloned, isolated } from './isolated';

export const isScalarId = (value: unknown) =>
  typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);

export function checkIdentity(connection: DocumentConnection, value: unknown, what: string) {
  if (!isScalarId(value) && !connection.identifies(value))
    throw new DatabaseError({ message: `${what} must be a string, number, boolean or identity` });
}

function checkDocument(document: unknown): asserts document is Document {
  if (!isFields(document)) throw new DatabaseError({ message: 'A document must be an object' });
  const operator = Object.keys(document).find((key) => key.startsWith('$'));
  if (operator !== undefined)
    throw new DatabaseError({ message: `A document field cannot start with "$": ${operator}` });
}

const changesId = (collection: string) =>
  new DatabaseError({ message: `The schema of ${collection} changes _id` });

/** The output of a schema under the identity of its document, which the schema cannot change. */
function identified(output: unknown, id: unknown, collection: string): Document {
  if (!isFields(output))
    throw new DatabaseError({
      message: `A document of ${collection} must be an object after its schema`,
    });
  if (output['_id'] === undefined) return { ...output, _id: id };
  if (isDeepStrictEqual(output['_id'], id)) return output;
  throw changesId(collection);
}

/**
 * Tells, after a schema had the document of `id`, whether it wrote into it: the bytes of an identity
 * can change under the same object.
 */
function unwritten(id: unknown) {
  const before = isolated(id);
  return () => isDeepStrictEqual(id, before);
}

/** Validates a stored document once. */
export const readOne = (
  schema: StandardSchemaV1 | undefined,
  collection: string,
  stored: Document,
) => {
  if (!schema) return Effect.succeed(stored);
  // Taken before the schema gets the document, which it can write into.
  const id = stored['_id'];
  const kept = unwritten(id);
  return validated(schema, stored, `A document of ${collection}`).pipe(
    Effect.flatMap((output) =>
      step(() => {
        if (!kept()) throw changesId(collection);
        return identified(output, id, collection);
      }),
    ),
  );
};

/** What the schema is given: the document, without an `_id` that is there but `undefined`. */
function inputOf(document: unknown) {
  checkDocument(document);
  const { _id: given, ...rest } = document;
  return { given, input: given === undefined ? rest : document };
}

/** The output of the schema under the identity it will be stored with. */
function candidateOf(
  connection: DocumentConnection,
  collection: string,
  given: unknown,
  output: unknown,
): Document {
  checkDocument(output);
  if (given !== undefined && output['_id'] !== undefined) identified(output, given, collection);
  const identity = given !== undefined ? given : (output['_id'] ?? connection.newIdentity());
  checkIdentity(connection, identity, `The _id of a document of ${collection}`);
  // `_id` first, as a database gives it back: a schema that looks at the order sees what a read will.
  const { _id: _, ...fields } = output;
  return { _id: identity, ...fields };
}

/**
 * The document to write: the output of the schema with its identity. Validating it again has to
 * give the same, or what is stored would not be what a read accepts, and nothing is written.
 */
export const prepare = (
  connection: DocumentConnection,
  schema: StandardSchemaV1 | undefined,
  collection: string,
  document: unknown,
) =>
  Effect.gen(function* () {
    const { given, input } = yield* step(() => inputOf(document));
    const kept = unwritten(given);
    // The schema gets a copy: what it writes into cannot reach the document of the caller.
    const output = schema
      ? yield* validated(
          schema,
          connection.stored ? isolated(input) : input,
          `The document for ${collection}`,
        )
      : input;
    if (!kept()) return yield* Effect.fail(changesId(collection));
    const candidate = yield* step(() => candidateOf(connection, collection, given, output));
    if (schema) yield* checkStable(connection, schema, collection, candidate);
    return candidate;
  });

const unstable = (collection: string) =>
  `The schema of ${collection} has to describe the stored document: validating what it produced rejects or changes it`;

/** The refusal, before writing, of a schema that rejects what it would be given to validate. */
const unreadable = (collection: string) => (cause: unknown) =>
  new DatabaseError({ message: `${unstable(collection)}. ${String(cause)}`, cause });

/**
 * The values of a document, sharing nothing a schema could write into, to compare before and after.
 * One that cannot be cloned cannot be checked, so it is refused; the reason would quote its values.
 */
const snapshot = (collection: string, document: Document) =>
  Effect.try({
    try: () => {
      const copy = cloned(document);
      checkDocument(copy);
      return copy;
    },
    catch: () =>
      new DatabaseError({
        message: `A document of ${collection} cannot be copied to check its schema: keep functions and other live values out of it`,
      }),
  });

// The schema gets the document itself, with the types it knows, and may write into it and hand it
// back: so the candidate is compared with what the schema answers and with itself from before.
const checkStable = (
  connection: DocumentConnection,
  schema: StandardSchemaV1,
  collection: string,
  candidate: Document,
) =>
  Effect.gen(function* () {
    const before = yield* snapshot(collection, candidate);
    const kept = unwritten(candidate['_id']);
    const again = yield* validated(schema, candidate, `The stored document of ${collection}`).pipe(
      Effect.mapError(unreadable(collection)),
    );
    // A read validates what the database gives back: once more only if it has another form.
    const form = yield* step(() => connection.stored?.(candidate));
    if (form && !sameDocument(form, candidate)) {
      // The schema gets a copy: what it writes into it cannot reach `form`.
      const given = yield* step(() => {
        const copy = isolated(form);
        checkDocument(copy);
        return copy;
      });
      const view = yield* readOne(schema, collection, given).pipe(
        Effect.mapError(unreadable(collection)),
      );
      yield* step(() => {
        if (!keeps(form, view, (other) => connection.stored?.(other) ?? other))
          throw new DatabaseError({ message: unstable(collection) });
      });
    }
    // Compare two snapshots: structuredClone turns Map subclasses into plain maps.
    const after = yield* snapshot(collection, candidate);
    yield* step(() => {
      if (
        !kept() ||
        !sameDocument(after, before) ||
        !sameDocument(identified(again, candidate['_id'], collection), candidate)
      )
        throw new DatabaseError({ message: unstable(collection) });
    });
  });
