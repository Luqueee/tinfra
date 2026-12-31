import { untilGone } from '../../../runtime/resources/containers';

/** The calls of one container on the Engine API, as `dockerode` offers them. */
export interface EngineApiContainer {
  stop(options: { t: number; abortSignal: AbortSignal }): Promise<unknown>;
  remove(options: { force: boolean; v: boolean }): Promise<unknown>;
  inspect(): Promise<unknown>;
}

export function statusOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'statusCode' in error
    ? error.statusCode
    : undefined;
}

async function exists(container: EngineApiContainer): Promise<boolean> {
  try {
    await container.inspect();
    return true;
  } catch (error) {
    if (statusOf(error) === 404) return false;
    throw error;
  }
}

/** `ContainerStop.stop` over the Engine API: 304 says it was stopped already, 404 that it is gone. */
export async function stopByApi(
  container: EngineApiContainer,
  seconds: number,
  signal: AbortSignal,
): Promise<void> {
  try {
    await container.stop({ t: seconds, abortSignal: signal });
  } catch (error) {
    if (statusOf(error) !== 304 && statusOf(error) !== 404) throw error;
  }
}

/** `ContainerStop.remove` over the Engine API: 409 is a removal under way, so it is waited for. */
export async function removeByApi(container: EngineApiContainer): Promise<void> {
  try {
    await container.remove({ force: true, v: true });
  } catch (error) {
    if (statusOf(error) === 404) return;
    if (statusOf(error) !== 409) throw error;
    await untilGone(() => exists(container), error);
  }
}
