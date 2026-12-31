import type { KeyValueConnection, KeyValueDriver } from '../driver';
import type { KeyValueConformanceCheck, KeyValueConformanceOptions } from './model';

export const check = (
  name: string,
  run: KeyValueConformanceCheck['run'],
): KeyValueConformanceCheck => ({ name, run });

/** Runs `use` over a connection of its own and removes the keys under the prefix afterwards. */
export async function connected(
  driver: KeyValueDriver,
  options: KeyValueConformanceOptions,
  use: (connection: KeyValueConnection, key: (name: string) => string) => Promise<void>,
): Promise<void> {
  await using connection = await driver.connect(options.outputs, {
    signal: new AbortController().signal,
  });
  const key = (name: string) => `${options.prefix}${name}`;
  try {
    await use(connection, key);
  } finally {
    for (const name of await connection.scan(`${options.prefix}*`)) await connection.delete(name);
  }
}
