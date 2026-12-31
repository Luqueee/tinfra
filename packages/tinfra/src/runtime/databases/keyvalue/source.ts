import type { KeyValueSource } from './model';
import { keyValueClient } from './client';
import type { KeyValueConnection, KeyValueDriver } from './driver';

/**
 * The key-value client of a container resource that uses `driver`.
 *
 * @param driver - The technology of the store.
 * @returns A source for `Resource.store`.
 */
export function keyValueSource<C extends KeyValueConnection>(
  driver: KeyValueDriver<C>,
): KeyValueSource<C> {
  return { client: (outputs, options) => keyValueClient(driver, outputs, options) };
}
