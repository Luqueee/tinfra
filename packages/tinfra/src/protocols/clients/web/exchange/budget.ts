import { captureLimits } from './limits';

let reserved = 0;

/** Bytes the open observations of this worker have reserved. */
export const reservedBytes = (): number => reserved;

/**
 * Reserves body bytes for one observation, before its action runs.
 *
 * @returns The release, which counts once.
 * @throws RangeError If the worker has no room left.
 */
export function reserve(bytes: number): () => void {
  const free = captureLimits.maxReservedBytes - reserved;
  if (bytes > free)
    throw new RangeError(
      `observe: ${bytes} body bytes needed and ${free} of ${captureLimits.maxReservedBytes} are free in this worker`,
    );
  reserved += bytes;
  let held = true;
  return () => {
    if (held) reserved -= bytes;
    held = false;
  };
}
