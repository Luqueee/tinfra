import { Effect } from 'effect';
import type { Fork, Resource } from '../resources';

interface Context<E> {
  readonly session: string;
  readonly signal: AbortSignal;
  /** For a preparation that fails half way and has to undo it. */
  readonly cleanupTimeoutMs: number;
  readonly failure: (cause: unknown) => E;
  /** Records how to remove the preparation when the session releases the resource. */
  readonly release: (step: (signal: AbortSignal) => unknown) => void;
  readonly register: (prepared: Fork) => void;
}

/**
 * Prepares a resource for isolation once per session; the preparation, and any copy left, is removed
 * before the resource is released. Resources that are not isolated keep their outputs.
 */
export function prepareIsolated<E>(
  resource: Resource,
  outputs: Readonly<Record<string, string>>,
  context: Context<E>,
) {
  const { isolation } = resource;
  if (!isolation || resource.isolate === undefined) return Effect.succeed(outputs);
  const { session, signal, cleanupTimeoutMs } = context;
  const preparing = { session, signal, cleanupTimeoutMs };
  return Effect.uninterruptible(
    Effect.tryPromise({
      try: () => isolation.prepare(outputs, preparing),
      catch: context.failure,
    }).pipe(
      Effect.tap((prepared) =>
        Effect.sync(() => {
          context.release((releaseSignal) => prepared.release({ signal: releaseSignal }));
          if (resource.keep === 'on-failure') context.register(prepared);
        }),
      ),
    ),
  ).pipe(Effect.map((prepared) => prepared.outputs));
}

/** What the prepared resources say still exists: kept copies, and leftovers of dead workers. */
export async function keptBy(prepared: readonly Fork[]): Promise<readonly string[]> {
  const lists = await Promise.all(
    prepared.map((item) => (item.kept ? item.kept() : Promise.resolve([]))),
  );
  return lists.flat();
}
