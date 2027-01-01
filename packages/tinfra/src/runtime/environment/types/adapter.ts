/** What a test gets besides its bindings, as its second argument. */
export interface TestContext {
  /** Aborts when the runner stops the test, for example on a timeout. Never does if the runner cannot tell. */
  readonly signal: AbortSignal;
}

/** Declares one test in a runner: its name, the runner's own options and its body, called with what the runner knows. */
export type RunnerTest<O extends object> = (
  name: string,
  options: O,
  fn: (context?: Partial<TestContext>) => unknown,
) => unknown;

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
  readonly test: RunnerTest<O> & { readonly skip: RunnerTest<O>; readonly only: RunnerTest<O> };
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
