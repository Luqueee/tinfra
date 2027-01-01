import { afterAll, test } from 'bun:test';
import type { TestOptions } from 'bun:test';
import type { Runner, TestContext } from '../../../environment/types';
import { readConnection } from '../connection';

/** The options of `bun:test` for one test: `timeout`, `retry` and `repeats`. */
export type BunTestOptions = TestOptions;

type Body = (context?: Partial<TestContext>) => unknown;

/** `bun:test` gives the body no signal, so it comes from the `timeout` of the test, when it has one. */
const timed =
  (fn: Body, { timeout = 0 }: BunTestOptions) =>
  async (): Promise<void> => {
    const limited = timeout > 0 && Number.isFinite(timeout);
    await fn(limited ? { signal: AbortSignal.timeout(timeout) } : undefined);
  };

/** `bun:test` wants a body that returns nothing; ours may return anything. */
const awaited = (fn: () => unknown) => async (): Promise<void> => {
  await fn();
};

/**
 * `bun:test` as a Tinfra {@link Runner}: pass it to `Tinfra.test`.
 *
 * Run the files with `tinfra test --runner=bun:test`: it serves the resources of the run and starts
 * `bun test --isolate`, handing every file the connection of that host, which each file asks for what
 * it needs. The options of `bun:test` (`timeout`, `retry`, `repeats`) go in the options of
 * each test next to `needs`.
 *
 * @remarks The first test of a file opens its scopes, so it also pays for building the `session` and
 * `suite` values. Needs `bun test --isolate`, which gives each file its own module registry, so each
 * file has its own scopes. Only works when Bun runs the files: it imports `bun:test`. The `signal` of
 * a test aborts only when that test sets `timeout`, because Bun does not say when it stops one.
 * @example
 * ```ts
 * // users.test.ts
 * import { expect } from 'bun:test';
 * import { bunTest } from 'tinfra/bun-test';
 * import t from './tinfra.config';
 *
 * const test = t.test(bunTest);
 * test('creates a user', async ({ api }) => {
 *   expect((await fetch(`${api.url}/users`, { method: 'POST' })).status).toBe(201);
 * });
 * ```
 */
export const bunTest: Runner<BunTestOptions> = {
  test: Object.assign(
    (name: string, options: BunTestOptions, fn: Body) => test(name, timed(fn, options), options),
    {
      skip: (name: string, options: BunTestOptions, fn: Body) =>
        test.skip(name, timed(fn, options), options),
      only: (name: string, options: BunTestOptions, fn: Body) =>
        test.only(name, timed(fn, options), options),
    },
  ),
  afterAll: (fn, timeoutMs) => afterAll(awaited(fn), timeoutMs),
  connection: readConnection,
};
