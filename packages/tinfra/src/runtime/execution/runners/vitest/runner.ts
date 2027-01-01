import { afterAll, inject, test } from 'vitest';
import type { TestOptions } from 'vitest';
import type { Runner } from '../../../environment/types';

declare module 'vitest' {
  interface ProvidedContext {
    /** The connection of the host of `tinfra test`; present only when run by it. */
    tinfraConnection?: string;
  }
}

/**
 * Vitest as a Tinfra {@link Runner}: pass it to `Tinfra.test`.
 *
 * `tinfra test` serves the resources from its main process and provides its connection to the
 * workers; each test file asks it for what it needs. Vitest's own test options (`timeout`, `retry`...)
 * go in the options of each test next to `needs`.
 *
 * @remarks Needs `isolate` (Vitest's default): each file evaluates the module that calls
 * `t.test(vitest)` on its own, which gives it its own scopes. The first test of a file opens them,
 * so it also pays for building the `session` and `suite` values; give it a longer `timeout` if those are slow.
 * @example
 * ```ts
 * // users.test.ts
 * import { expect } from 'vitest';
 * import { vitest } from 'tinfra/vitest';
 * import t from './tinfra.config';
 * const test = t.test(vitest);
 * test('creates a user', async ({ api }) => {
 *   expect((await fetch(`${api.url}/users`, { method: 'POST' })).status).toBe(201);
 * });
 * ```
 */
export const vitest: Runner<TestOptions> = {
  test,
  afterAll: (fn, timeoutMs) => afterAll(fn, timeoutMs),
  connection: () => inject('tinfraConnection'),
};
