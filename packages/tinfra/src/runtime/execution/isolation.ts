import { Effect } from 'effect';
import { TinfraError } from '../errors';
import { releaseLate, runMigration, unlessExpired } from '../resources';
import type { Fork, Resource } from '../resources';
import { commandOf } from './graph';
import type { Startup } from './race';

type Outputs = Readonly<Record<string, string>>;

interface Context<E> {
  readonly session: string;
  readonly signal: AbortSignal;
  /** Past `expired` the preparation is no longer waited for; a migration runs only `inTime`. */
  readonly startup: Startup<E>;
  /** For a preparation that fails half way and has to undo it. */
  readonly cleanupTimeoutMs: number;
  /** Where a declared migration runs; defaults to the working directory. */
  readonly migrationCwd?: string | undefined;
  readonly failure: (cause: unknown) => E;
  /** Records how to remove the preparation when the session releases the resource. */
  readonly release: (step: (signal: AbortSignal) => unknown) => void;
  readonly register: (prepared: Fork) => void;
}

const releaseOf = (prepared: Fork) => (signal: AbortSignal) => prepared.release({ signal });

/**
 * Prepares a resource for isolation once per session; the preparation, and any copy left, is removed
 * before the resource is released. Resources that are not isolated keep their outputs.
 */
function prepareIsolated<E>(resource: Resource, outputs: Outputs, context: Context<E>) {
  const { isolation } = resource;
  if (!isolation || resource.isolate === undefined) return Effect.succeed(outputs);
  const { session, signal, cleanupTimeoutMs } = context;
  const { expired } = context.startup;
  const preparing = { session, signal, cleanupTimeoutMs };
  return Effect.uninterruptible(
    Effect.suspend(() => {
      const work = (async () => isolation.prepare(outputs, preparing))();
      return unlessExpired(work, expired).pipe(
        Effect.tap((prepared) =>
          Effect.sync(() => {
            context.release(releaseOf(prepared));
            if (resource.keep === 'on-failure') context.register(prepared);
          }),
        ),
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (!expired?.aborted || error !== expired.reason) return;
            context.release((late) => releaseLate(work, (prepared) => releaseOf(prepared)(late)));
          }),
        ),
        Effect.mapError(context.failure),
      );
    }),
  ).pipe(Effect.map((prepared) => prepared.outputs));
}

/** The one place a declared migration runs: on the private template when isolated. */
function migrate<E>(resource: Resource, outputs: Outputs, context: Context<E>) {
  const { migrate: declared, isolate, isolation } = resource;
  if (declared === undefined) return Effect.void;
  const command = commandOf(declared);
  const { signal, cleanupTimeoutMs, migrationCwd: cwd } = context;
  const options = { signal, cleanupTimeoutMs, ...(cwd === undefined ? {} : { cwd }) };
  // Uninterruptible: nothing is released while the command may still be writing.
  return Effect.uninterruptible(
    Effect.tryPromise({
      try: async () => {
        signal.throwIfAborted();
        const url = isolate === undefined ? outputs['url'] : isolation?.templateUrl?.(outputs);
        if (!url) throw new TinfraError('missing_output', 'There is no URL to migrate');
        await runMigration(command, url, options);
      },
      catch: context.failure,
    }),
  );
}

/** Leaves a ready resource as its dependents and tests get it: copyable first, then migrated. */
export function prepareTarget<E>(resource: Resource, outputs: Outputs, context: Context<E>) {
  return prepareIsolated(resource, outputs, context).pipe(
    // A preparation that blocked the event loop past the deadline must not start the command.
    Effect.tap(() => context.startup.inTime),
    Effect.tap((prepared) => migrate(resource, prepared, context)),
  );
}

/** What the prepared resources say still exists: kept copies, and leftovers of dead workers. */
export async function keptBy(prepared: readonly Fork[]): Promise<readonly string[]> {
  const lists = await Promise.all(
    prepared.map((item) => (item.kept ? item.kept() : Promise.resolve([]))),
  );
  return lists.flat();
}
