import { deepStrictEqual, rejects } from 'node:assert/strict';
import type { KeyValueDriver } from './driver';
import { check, connected } from './checks/connected';
import type { KeyValueConformanceCheck, KeyValueConformanceOptions } from './checks/model';
import { pubsub, withoutPubsub } from './checks/pubsub';
import { lifetimes, numbered, values } from './checks/values';

export type { KeyValueConformanceCheck, KeyValueConformanceOptions };

function withoutDatabases(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  return [
    check('offers no numbered databases', () =>
      connected(driver, options, async (connection) => {
        deepStrictEqual(typeof connection.select, 'undefined');
      }),
    ),
  ];
}

/**
 * The checks every {@link KeyValueDriver} must pass: values of any shape, missing keys, overwrite,
 * delete, pattern scans, lifetimes in milliseconds, numbered databases and publish/subscribe (or,
 * with `databases: false` or `pubsub: false`, that it offers none), a connection attempt that is
 * already cancelled, and a connection that closes twice.
 *
 * @param driver - The driver under test.
 * @param options - A running store and a key prefix the suite may use and clean.
 * @returns Checks to run one by one from your test runner; they need the store in `options`.
 * @example
 * ```ts
 * for (const check of conformance.keyValue(driver, { outputs, prefix: 'tinfra:conf:' }))
 *   it(check.name, () => check.run());
 * ```
 */
export function runKeyValueDriverConformance(
  driver: KeyValueDriver,
  options: KeyValueConformanceOptions,
): readonly KeyValueConformanceCheck[] {
  return [
    ...values(driver, options),
    ...lifetimes(driver, options),
    ...(options.databases === false ? withoutDatabases : numbered)(driver, options),
    ...(options.pubsub === false ? withoutPubsub : pubsub)(driver, options),
    {
      name: 'refuses to connect once cancelled',
      run: () => rejects(driver.connect(options.outputs, { signal: AbortSignal.abort() })),
    },
    {
      name: 'closes a connection twice without failing',
      async run() {
        const connection = await driver.connect(options.outputs, {
          signal: new AbortController().signal,
        });
        await connection[Symbol.asyncDispose]();
        await connection[Symbol.asyncDispose]();
      },
    },
  ];
}
