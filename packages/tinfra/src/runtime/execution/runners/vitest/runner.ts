import { afterAll, inject, test } from 'vitest';
import type { TestOptions } from 'vitest';
import type { Runner, SessionOutputs } from '../../../environment/types';

declare module 'vitest' {
  interface ProvidedContext {
    /** Outputs of the resources that `tinfra test` acquired; present only when run by `tinfra test`. */
    tinfraOutputs?: SessionOutputs;
  }
}

/**
 * Vitest as a Tinfra {@link Runner}: pass it to `Tinfra.test`.
 *
 * `tinfra test` acquires the resources once, in its main process, and provides their outputs to the
 * workers; each test file then attaches to them. Vitest's own test options (`timeout`, `retry`...)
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
  outputs: () => inject('tinfraOutputs'),
};
