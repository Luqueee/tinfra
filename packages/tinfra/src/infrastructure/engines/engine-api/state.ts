import { inspectedState } from '../../../runtime/resources/containers';
import type { EngineApiContainer } from './removal';

/**
 * The last start of a container, as `since` of its logs takes it. It is the engine's own clock,
 * the one that stamps the log lines.
 */
export async function startedSince(container: EngineApiContainer): Promise<string> {
  const info = await container.inspect();
  const state = typeof info === 'object' && info !== null && 'State' in info ? info.State : null;
  if (typeof state !== 'object' || state === null || !('StartedAt' in state))
    throw new Error('The engine reported no start time');
  const startedAt = String(state.StartedAt);
  // `Date` would round the fraction to milliseconds, which lets older lines back in.
  const fraction = /\.(\d+)/.exec(startedAt)?.[1] ?? '';
  const seconds = Math.floor(Date.parse(startedAt.replace(/\.\d+/, '')) / 1000);
  return `${seconds}.${fraction.padEnd(9, '0')}`;
}

/** `RunningContainer.inspect` over the Engine API; a container that is gone is not running. */
export async function stateByApi(container: EngineApiContainer) {
  try {
    const info = await container.inspect();
    const state: unknown =
      typeof info === 'object' && info !== null && 'State' in info ? info.State : undefined;
    return inspectedState(state);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'statusCode' in error)
      if (error.statusCode === 404) return { running: false };
    throw error;
  }
}
