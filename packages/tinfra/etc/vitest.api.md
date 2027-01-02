# Public API: tinfra/vitest

<!-- Changes require maintainer review. -->

## Exports

````text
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
export declare const vitest: Runner<TestOptions>;
````

## Referenced, not exported

```text
/** Declares one test in a runner: its name, the runner's own options and its body, called with what the runner knows. */
export type RunnerTest<O extends object> = (name: string, options: O, fn: (context?: {
    readonly signal?: AbortSignal;
}) => unknown) => unknown;

/**
 * What Tinfra needs from a test runner. Vitest, `node:test` and others implement it with a few lines;
 * Tinfra never imports any of them.
 *
 * @typeParam O - The runner's own per-test options (timeouts, retries...), passed through untouched.
 * @remarks `afterAll` must be per test file. Scopes are opened by the first test that runs, never in
 * a hook, because a runner may run hooks before the file has declared its tests (`node:test` does).
 * `connection` returns what `tinfra test` handed to this process.
 */
export interface Runner<O extends object = object> {
    /** Declares a test; `skip` and `only` declare a skipped or focused one. */
    readonly test: RunnerTest<O> & {
        readonly skip: RunnerTest<O>;
        readonly only: RunnerTest<O>;
    };
    /**
     * Runs `fn` once after the last test of the file. `timeoutMs` is how long the hook may take: the
     * cleanup deadline of the project and a margin, so that the failure of Tinfra, which names what
     * was not released, arrives before that of the runner. Pass it on as the timeout of the hook.
     */
    afterAll(fn: () => unknown, timeoutMs?: number): unknown;
    /**
     * The `Host.connection` that `tinfra test` handed to this process; `undefined` outside it, where
     * each file acquires what its tests need. It is a secret: return it, and put it nowhere else.
     */
    connection(): string | undefined;
}
```
