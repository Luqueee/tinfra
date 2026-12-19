import { afterAll, test } from 'bun:test';
import type { TestOptions } from 'bun:test';
import type { Runner } from '../../../environment/types';
import { readOutputs } from '../outputs';

/** The options of `bun:test` for one test: `timeout`, `retry` and `repeats`. */
export type BunTestOptions = TestOptions;

/** `bun:test` wants a body that returns nothing; ours may return anything. */
const awaited = (fn: () => unknown) => async (): Promise<void> => {
  await fn();
};

/**
 * `bun:test` as a Tinfra {@link Runner}: pass it to `Tinfra.test`.
 *
 * Run the files with `tinfra test --runner=bun:test`: it acquires the resources once and starts
 * `bun test --isolate`, handing the outputs to every file through `TINFRA_OUTPUTS`. Each file
 * attaches to them. The options of `bun:test` (`timeout`, `retry`, `repeats`) go in the options of
 * each test next to `needs`.
 *
 * @remarks The first test of a file opens its scopes, so it also pays for building the `session` and
 * `suite` values. Needs `bun test --isolate`, which gives each file its own module registry, so each
 * file has its own scopes. Only works when Bun runs the files: it imports `bun:test`.
 * @example
 * ```ts
 * // users.test.ts
 * import { expect } from 'bun:test';
 * import { bunTest } from 'tinfra/bun-test';
 * import t from '../../bun-test/tinfra.config';
 *
 * const test = t.test(bunTest);
 * test('creates a user', { needs: ['api'], timeout: 10_000 }, async ({ api }) => {
 *   expect((await fetch(`${api.url}/users`, { method: 'POST' })).status).toBe(201);
 * });
 * ```
 */
export const bunTest: Runner<BunTestOptions> = {
  test: Object.assign(
    (name: string, options: BunTestOptions, fn: () => unknown) => test(name, awaited(fn), options),
    {
      skip: (name: string, options: BunTestOptions, fn: () => unknown) =>
        test.skip(name, awaited(fn), options),
      only: (name: string, options: BunTestOptions, fn: () => unknown) =>
        test.only(name, awaited(fn), options),
    },
  ),
  afterAll: (fn) => afterAll(awaited(fn)),
  outputs: readOutputs,
};
