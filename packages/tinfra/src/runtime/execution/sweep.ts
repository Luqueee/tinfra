import { Effect } from 'effect';
import { reapOrphans, reapStateDirectories } from '../resources/containers';
import type { Capabilities } from '../resources';

/** Containers and directories a dead run left behind; whatever goes wrong never fails the session. */
export function sweepOrphans({ containers }: Capabilities) {
  const directories = Effect.ignore(Effect.tryPromise(() => reapStateDirectories()));
  if (!containers) return directories;
  const orphans = Effect.ignore(
    Effect.tryPromise(() => reapOrphans(containers, { signal: AbortSignal.timeout(10_000) })),
  );
  return Effect.andThen(directories, orphans);
}
