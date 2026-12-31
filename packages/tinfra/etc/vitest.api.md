# Public API: tinfra/vitest

<!-- Changes require maintainer review. -->

## Exports

````text
/** The outcome of one step of a {@link Sweep}. */
export interface SweepStep {
    /** The name the step was run with; names may repeat. */
    readonly name: string;
    /** `false` when the body threw or rejected. */
    readonly ok: boolean;
    /** What the body threw or rejected with, as thrown; present only when `ok` is `false`. */
    readonly error?: unknown;
}

/** Options of {@link sweep}. */
export interface SweepOptions {
    /** Where the lines go. Default: `console.log`, so they appear in the output of the test run. */
    readonly log?: (line: string) => void;
}

/**
 * Independent checks over one expensive scenario, run to the end so a single run shows every finding.
 *
 * @example
 * ```ts
 * const s = sweep();
 * await s.run('lists users', async () => expect(await users.list()).toHaveLength(2));
 * await s.run('rejects a bad token', async () => expect(await call('bad')).toBe(401));
 * s.finish();
 * ```
 */
export interface Sweep {
    /** The steps run so far, in order. */
    readonly steps: readonly SweepStep[];
    /**
     * Runs one named step and records its outcome; a thrown or rejected error is recorded, never rethrown.
     * Await each step before starting the next.
     */
    run(name: string, body: () => void | Promise<void>): Promise<void>;
    /**
     * Prints the summary and throws if any step failed: an `AggregateError` of the step errors (a non-`Error`
     * value is wrapped in an `Error`) whose message is `N of M steps failed: a; b`. It does not throw when every
     * step passed or none ran. Calling `run` afterwards is allowed; a later `finish` summarises all steps.
     */
    finish(): void;
}

/**
 * Creates a {@link Sweep}. Lines: `=== name` before a step, `PASS name` or `FAIL name: message` after it, and a
 * `SWEEP SUMMARY` at `finish()`.
 *
 * @example
 * ```ts
 * import { sweep, vitest } from 'tinfra/vitest';
 * import t from './tinfra.config';
 *
 * const test = t.test(vitest);
 * test('checks the stack', async ({ api }) => {
 *   const s = sweep();
 *   await s.run('health', async () => {
 *     if (!(await fetch(`${api.url}/health`)).ok) throw new Error('unhealthy');
 *   });
 *   s.finish();
 * });
 * ```
 */
export declare function sweep(options?: SweepOptions): Sweep;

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
export declare const vitest: Runner<TestOptions>;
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
```
