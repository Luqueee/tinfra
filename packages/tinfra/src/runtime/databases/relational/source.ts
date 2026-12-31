import { Effect } from 'effect';
import type { SchemaSource } from '../model';
import { refuseMigration } from '../migration';
import type { RelationalDriver } from './driver';
import { relationalClient } from './client';
import { attempt, open, settle } from './open';

/**
 * The {@link SchemaSource} of a resource whose database is reached through `driver`: reads its
 * catalog and builds its schema-aware client.
 *
 * @param driver - The technology of the database.
 * @returns A schema source for `Resource.schema`.
 */
export function relationalSchemaSource(driver: RelationalDriver): SchemaSource;
export function relationalSchemaSource(
  driver: RelationalDriver,
  removed?: { readonly migrate?: unknown },
): SchemaSource {
  refuseMigration('relationalSchemaSource', removed?.migrate);
  return {
    introspect: (outputs, { signal }) =>
      settle(
        Effect.scoped(
          Effect.gen(function* () {
            const connection = yield* open(driver, outputs, signal, () => {});
            return yield* attempt(() => connection.catalog());
          }),
        ),
        signal,
      ),
    client: (outputs, schema) => relationalClient(driver, outputs, schema),
  };
}
