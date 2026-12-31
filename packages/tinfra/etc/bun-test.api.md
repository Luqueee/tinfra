# Public API: tinfra/bun-test

<!-- Changes require maintainer review. -->

## Exports

````text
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
export declare const bunTest: Runner<BunTestOptions>;
````

## Referenced, not exported

```text
/** What a test gets besides its bindings, as its second argument. */
export interface TestContext {
    /** Aborts when the runner stops the test, for example on a timeout. Never does if the runner cannot tell. */
    readonly signal: AbortSignal;
}

/** Declares one test in a runner: its name, the runner's own options and its body, called with what the runner knows. */
export type RunnerTest<O extends object> = (name: string, options: O, fn: (context?: Partial<TestContext>) => unknown) => unknown;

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
    /**
     * Runs `fn` once after the last test of the file. `timeoutMs` is how long the hook may take: the
     * cleanup deadline of the project and a margin, so that the failure of Tinfra, which names what
     * was not released, arrives before that of the runner. Pass it on as the timeout of the hook.
     */
    afterAll(fn: () => unknown, timeoutMs?: number): unknown;
    /** The outputs of the resources `tinfra test` acquired; `undefined` outside `tinfra test`. */
    outputs(): SessionOutputs | undefined;
}

/** The outputs of acquired resources by binding name; plain strings, so they can cross a process boundary. */
export type SessionOutputs = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** The options of `bun:test` for one test: `timeout`, `retry` and `repeats`. */
export type BunTestOptions = TestOptions;
```
