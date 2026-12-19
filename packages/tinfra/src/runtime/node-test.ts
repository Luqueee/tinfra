import { after, test } from 'node:test';
import type { TestOptions } from 'node:test';
import { outputsFromEnvironment } from './environment';
import type { Runner } from './environment/types';

/** `node:test` wants a body that returns nothing; ours may return anything. */
const awaited = (fn: () => unknown) => async (): Promise<void> => {
  await fn();
};

/**
 * `node:test` as a Tinfra {@link Runner}: pass it to `Tinfra.test`.
 *
 * Run the files with `tinfra test --runner=node:test`: it acquires the resources once and starts
 * `node --test`, handing the outputs to every file through `TINFRA_OUTPUTS`. Each file attaches to
 * them. The options of `node:test` (`timeout`, `concurrency`...) go in the options of each test
 * next to `needs`.
 *
 * @remarks The first test of a file opens its scopes, so it also pays for building the `session` and
 * `suite` values. Needs the default process isolation of `node --test`, one process per file, so each
 * file has its own scopes. Imports and runs TypeScript files natively on Node 24 or later.
 * @example
 * ```ts
 * // users.test.ts
 * import assert from 'node:assert/strict';
 * import { nodeTest } from 'tinfra/node-test';
 * import lq from '../../node-test/tinfra.config';
 *
 * const test = lq.test(nodeTest);
 * test('creates a user', { needs: ['api'], timeout: 10_000 }, async ({ api }) => {
 *   assert.equal((await fetch(`${api.url}/users`, { method: 'POST' })).status, 201);
 * });
 * ```
 */
export const nodeTest: Runner<TestOptions> = {
  test: Object.assign(
    (name: string, options: TestOptions, fn: () => unknown) => test(name, options, awaited(fn)),
    {
      skip: (name: string, options: TestOptions, fn: () => unknown) =>
        test.skip(name, options, awaited(fn)),
      only: (name: string, options: TestOptions, fn: () => unknown) =>
        test.only(name, options, awaited(fn)),
    },
  ),
  afterAll: (fn) => after(awaited(fn)),
  outputs: outputsFromEnvironment,
};
