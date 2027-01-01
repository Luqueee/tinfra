import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Data, Effect, Result } from 'effect';
import type { DatabaseSchema, SchemaSource } from '../../databases';
import { driftOf } from './drift';
import { renderSchema } from './render';

/** Options of `Tinfra.introspect`. */
export interface IntrospectOptions {
  /** Directory that holds the generated files; the schema goes to `<dir>/<name>/schema.ts`. */
  readonly dir: string;
  /** Compare with the file on disk instead of writing it; see {@link IntrospectResult.stale}. */
  readonly check?: boolean;
  /** Directory the migration command runs in; defaults to the working directory. */
  readonly cwd?: string;
  /** Cancels the run and releases the database. */
  readonly signal?: AbortSignal;
}

/** What `Tinfra.introspect` reports. */
export interface IntrospectResult {
  /** The generated file: written, or compared with when `check` was set. */
  readonly path: string;
  /** What was read from the database. */
  readonly schema: DatabaseSchema;
  /** The file is missing or differs from the schema; with `check` nothing was written. */
  readonly stale: boolean;
  /** Why it is stale, by table and column; empty when it is not. */
  readonly changes: readonly string[];
}

class IntrospectionError extends Data.TaggedError('IntrospectionError')<{
  readonly cause: unknown;
}> {}

const attempt = <A>(operation: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: operation, catch: (cause) => new IntrospectionError({ cause }) });

function current(path: string) {
  return attempt(() => readFile(path, 'utf8')).pipe(
    Effect.catchIf(
      (error) =>
        error.cause instanceof Error && 'code' in error.cause && error.cause.code === 'ENOENT',
      () => Effect.succeed(undefined),
    ),
  );
}

function introspection(
  source: SchemaSource,
  outputs: Readonly<Record<string, string>>,
  target: { readonly name: string } & IntrospectOptions,
) {
  return Effect.gen(function* () {
    const schema = yield* attempt((signal) => source.introspect(outputs, { signal }));
    const path = join(target.dir, target.name, 'schema.ts');
    const text = renderSchema(target.name, schema);
    const previous = yield* current(path);
    const differs = previous !== text;
    const stale = differs && Boolean(target.check);
    if (differs && !target.check) {
      yield* attempt(() => mkdir(dirname(path), { recursive: true }));
      yield* attempt(() => writeFile(path, text));
    }
    return { path, schema, stale, changes: stale ? driftOf(previous, schema) : [] };
  });
}

/**
 * Reads the schema of a running database and writes or checks its `schema.ts`. Its migration, if
 * any, already ran when it was acquired.
 *
 * @param source - The `schema` of the resource: its reader.
 * @param outputs - The outputs of the acquired resource.
 * @param target - The binding `name` and the options of the run.
 * @returns The file, the schema and whether it was stale.
 * @throws If the schema cannot be read or written.
 */
export async function runIntrospection(
  source: SchemaSource,
  outputs: Readonly<Record<string, string>>,
  target: { readonly name: string } & IntrospectOptions,
): Promise<IntrospectResult> {
  const result = await Effect.runPromise(
    Effect.result(introspection(source, outputs, target)),
    target.signal ? { signal: target.signal } : undefined,
  );
  if (Result.isFailure(result)) throw result.failure.cause;
  return result.success;
}
