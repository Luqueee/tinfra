/// <reference types="bun-types/test" />
import { afterAll, test } from 'bun:test';
import { outputsFromEnvironment } from './environment';
import type { Runner } from './environment/types';

/** The options of a Bun test that go next to `needs`. */
export interface BunTestOptions {
  /** Milliseconds before the test fails (Bun's default is 5000). */
  readonly timeout?: number;
  /** Times to retry the test if it fails. */
  readonly retry?: number;
  /** Times to run the test again, whether it passed or failed. */
  readonly repeats?: number;
}

/** Bun wants a body that returns nothing; ours may return anything. */
const awaited = (fn: () => unknown) => async (): Promise<void> => {
  await fn();
};

/**
 * `bun test` as a Tinfra {@link Runner}: pass it to `Tinfra.test`.
 *
 * Run the files with `tinfra test --runner=bun`: it acquires the resources once and starts
 * `bun test`, handing the outputs to every file through `TINFRA_OUTPUTS`. Each file attaches to
 * them. Bun's test options (`timeout`, `retry`, `repeats`) go in the options of each test next to
 * `needs`.
 *
 * @remarks The first test of a file opens its scopes, so it also pays for building the `session` and
 * `suite` values; give it a longer `timeout` if those are slow. `bun` must be on the `PATH`.
 * @example
 * ```ts
 * // users.test.ts
 * import { expect } from 'bun:test';
 * import { bunTest } from 'tinfra/bun';
 * import lq from '../../bun/tinfra.config';
 *
 * const test = lq.test(bunTest);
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
  outputs: outputsFromEnvironment,
};
