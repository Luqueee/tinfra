import { Effect, Result } from 'effect';
import { TinfraError } from '../../errors';
import type { Environment } from '../../resources';
import type { SchemaSource } from '../../databases';
import { runIntrospection } from './run';
import type { IntrospectOptions, IntrospectResult } from './run';

/** What introspection needs from the host that acquired the resources. */
export interface Hosted {
  readonly outputs: Readonly<Record<string, Readonly<Record<string, string>>>>;
  close(): Promise<void>;
}

/**
 * The schema source of `name`. Introspection only migrates a database it knows to be new, so what
 * `resources` declares otherwise, `name` or anything it waits for, is rejected before anything runs.
 */
export function schemaOf(name: string, resources: Environment): SchemaSource {
  const schema = resources[name]?.schema;
  if (!schema)
    throw new TinfraError('missing_schema', `"${name}" is not a resource that offers a schema`);
  for (const [id, { migrate, data }] of Object.entries(resources))
    if (migrate !== undefined && data !== 'new')
      throw new TinfraError(
        'migration_failed',
        `"${id}" may hold data from before, and introspection never migrates it: introspect a disposable database instead`,
      );
  return schema;
}

/** Opens a host, introspects one resource with its outputs and always closes the host. */
export async function introspectWithHost(
  source: SchemaSource,
  target: { readonly name: string } & IntrospectOptions,
  open: () => Promise<Hosted>,
): Promise<IntrospectResult> {
  let cleanupError: unknown;
  let cleanupFailed = false;
  const program = Effect.scoped(
    Effect.gen(function* () {
      const host = yield* Effect.acquireRelease(
        Effect.tryPromise({ try: open, catch: (error) => error }),
        (owned) =>
          Effect.tryPromise({ try: () => owned.close(), catch: (error) => error }).pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                cleanupFailed = true;
                cleanupError = error;
              }),
            ),
          ),
      );
      return yield* Effect.uninterruptible(
        Effect.tryPromise({
          try: () => runIntrospection(source, host.outputs[target.name] ?? {}, target),
          catch: (error) => error,
        }),
      );
    }),
  );
  const result = await Effect.runPromise(
    Effect.result(program),
    target.signal ? { signal: target.signal } : undefined,
  );
  if (cleanupFailed) {
    if (Result.isFailure(result)) throw new SuppressedError(cleanupError, result.failure);
    throw cleanupError;
  }
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}
