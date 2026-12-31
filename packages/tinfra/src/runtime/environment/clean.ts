import { TinfraError } from '../errors';
import { reapOrphans, reapStateDirectories } from '../resources/containers';
import { environment } from './core';
import type { State } from './core';

/** What `Tinfra.clean` does: removes what dead runs left behind and says what it removed. */
export async function cleanLeftovers(
  state: State,
  signal: AbortSignal | undefined,
): Promise<readonly string[]> {
  const { containers } = state.capabilities;
  await reapStateDirectories();
  if (containers) return reapOrphans(containers, { signal: signal ?? AbortSignal.timeout(30_000) });
  // A project of component resources alone has nothing left to do without a platform.
  const resources = Object.values(environment(state));
  if (resources.some(({ provider }) => provider.kind === 'component')) return [];
  throw new TinfraError(
    'missing_capability',
    'No container platform is registered: tinfra.use(docker())',
  );
}
