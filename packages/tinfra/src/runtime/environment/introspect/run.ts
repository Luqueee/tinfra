import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Data, Effect, Result } from 'effect';
import { TinfraError } from '../../errors';
import { migrationEnv } from '../../databases';
import type { DatabaseSchema, SchemaSource } from '../../databases';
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
}

class IntrospectionError extends Data.TaggedError('IntrospectionError')<{
  readonly cause: unknown;
}> {}

const attempt = <A>(operation: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: operation, catch: (cause) => new IntrospectionError({ cause }) });

/** Runs the migration command with the database URL in its environment. */
function migrate(command: readonly string[], url: string, cwd: string | undefined) {
  const [program, ...args] = command;
  if (program === undefined) return Effect.void;
  return Effect.scoped(
    Effect.gen(function* () {
      const process = yield* Effect.acquireRelease(
        Effect.try({
          try: () => {
            const child = spawn(program, args, {
              stdio: 'inherit',
              ...(cwd === undefined ? {} : { cwd }),
              env: { ...globalThis.process.env, ...migrationEnv(url) },
            });
            const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
            const done = new Promise<void>((resolve, reject) => {
              child.once('error', reject);
              child.once('close', (code) =>
                code === 0
                  ? resolve()
                  : reject(
                      new TinfraError(
                        'migration_failed',
                        `The migration command failed with exit code ${code}`,
                      ),
                    ),
              );
            });
            return { child, closed, done };
          },
          catch: (cause) => new IntrospectionError({ cause }),
        }),
        ({ child, closed }) =>
          Effect.promise(async () => {
            if (child.exitCode === null && child.signalCode === null) child.kill();
            await closed;
          }),
      );
      yield* attempt(() => process.done);
    }),
  );
}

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
    if (source.migrate) {
      const url = outputs['url'];
      if (url === undefined)
        return yield* Effect.fail(
          new IntrospectionError({
            cause: new TinfraError(
              'missing_output',
              `"${target.name}" has no url output to hand to its migration`,
            ),
          }),
        );
      yield* migrate(source.migrate, url, target.cwd);
    }
    const schema = yield* attempt((signal) => source.introspect(outputs, { signal }));
    const path = join(target.dir, target.name, 'schema.ts');
    const text = renderSchema(target.name, schema);
    const stale = (yield* current(path)) !== text;
    if (stale && !target.check) {
      yield* attempt(() => mkdir(dirname(path), { recursive: true }));
      yield* attempt(() => writeFile(path, text));
    }
    return { path, schema, stale: stale && Boolean(target.check) };
  });
}

/**
 * Brings a running database to its current schema, reads it and writes or checks its `schema.ts`.
 *
 * @param source - The `schema` of the resource: its migration command and its reader.
 * @param outputs - The outputs of the acquired resource; `url` is handed to the migration.
 * @param target - The binding `name` and the options of the run.
 * @returns The file, the schema and whether it was stale.
 * @throws If the migration fails or the schema cannot be read or written.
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
