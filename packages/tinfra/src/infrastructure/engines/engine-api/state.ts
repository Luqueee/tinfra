import { inspectedState } from '../../../runtime/resources/containers';
import { statusOf } from './removal';
import type { EngineApiContainer } from './removal';

async function inspected(container: EngineApiContainer) {
  const info = await container.inspect();
  const state = typeof info === 'object' && info !== null && 'State' in info ? info.State : null;
  return inspectedState(state);
}

/**
 * The last start of a container, as `since` of its logs takes it. It is the engine's own clock,
 * the one that stamps the log lines.
 */
export async function startedSince(container: EngineApiContainer): Promise<string> {
  const { startedAt } = await inspected(container);
  if (startedAt === undefined) throw new Error('The engine reported no start time');
  // `Date` would round the fraction to milliseconds, which lets older lines back in.
  const fraction = /\.(\d+)/.exec(startedAt)?.[1] ?? '';
  const seconds = Math.floor(Date.parse(startedAt.replace(/\.\d+/, '')) / 1000);
  return `${seconds}.${fraction.padEnd(9, '0')}`;
}

/** `RunningContainer.inspect` over the Engine API; a container that is gone is not running. */
export async function stateByApi(container: EngineApiContainer) {
  try {
    return await inspected(container);
  } catch (error) {
    if (statusOf(error) === 404) return { running: false };
    throw error;
  }
}
