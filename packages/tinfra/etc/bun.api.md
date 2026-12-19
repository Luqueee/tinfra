# Public API: tinfra/bun

<!-- Changes require maintainer review. -->

## Exports

````text
/** The options of a Bun test that go next to `needs`. */
export interface BunTestOptions {
    /** Milliseconds before the test fails (Bun's default is 5000). */
    readonly timeout?: number;
    /** Times to retry the test if it fails. */
    readonly retry?: number;
    /** Times to run the test again, whether it passed or failed. */
    readonly repeats?: number;
}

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
export declare const bunTest: Runner<BunTestOptions>;
````

## Referenced, not exported

```text
/** The outputs of acquired resources by binding name; plain strings, so they can cross a process boundary. */
export type SessionOutputs = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** Declares one test in a runner: its name, the runner's own options and its body. */
export type RunnerTest<O extends object> = (name: string, options: O, fn: () => unknown) => unknown;

/**
 * What Tinfra needs from a test runner. Vitest, `node:test` and others implement it with a few lines;
 * Tinfra never imports any of them.
 *
 * @typeParam O - The runner's own per-test options (timeouts, retries...), passed through untouched.
 * @remarks `afterAll` must be per test file. Scopes are opened by the first test that runs, never in
 * a hook, because a runner may run hooks before the file has declared its tests (`node:test` does).
 * `outputs` returns what `tinfra test` handed to this process.
 */
export interface Runner<O extends object = object> {
    /** Declares a test; `skip` and `only` declare a skipped or focused one. */
    readonly test: RunnerTest<O> & {
        readonly skip: RunnerTest<O>;
        readonly only: RunnerTest<O>;
    };
    /** Runs `fn` once after the last test of the file. */
    afterAll(fn: () => unknown): unknown;
    /** The outputs of the resources `tinfra test` acquired; `undefined` outside `tinfra test`. */
    outputs(): SessionOutputs | undefined;
}
```
