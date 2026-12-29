import type {
  Bindings,
  Host,
  Names,
  Selected,
  SessionScope,
  SessionOutputs,
  StartOptions,
} from './bindings';
import type { IntrospectOptions, IntrospectResult } from '../introspect';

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
 * `outputs` returns what `tinfra test` handed to this process.
 */
export interface Runner<O extends object = object> {
  /** Declares a test; `skip` and `only` declare a skipped or focused one. */
  readonly test: RunnerTest<O> & { readonly skip: RunnerTest<O>; readonly only: RunnerTest<O> };
  /** Runs `fn` once after the last test of the file. */
  afterAll(fn: () => unknown): unknown;
  /** The outputs of the resources `tinfra test` acquired; `undefined` outside `tinfra test`. */
  outputs(): SessionOutputs | undefined;
}

export interface TinfraTesting<Description> {
  /** Reads the configuration of this project's managed test runner. */
  testing(): { readonly inferNeeds: boolean };
  /** The managed runner infers test bindings by default. Set `inferNeeds` to false to host all resources without analysis. */
  testing(options: { readonly inferNeeds: boolean }): Description;
}

/** Options of a test declared through {@link TinfraTest}: the runner's own, plus the bindings it uses. */
export type TinfraTestOptions<N extends readonly string[], O extends object> = O & {
  /** The bindings the test receives, and what they need. Only these are opened. */
  readonly needs: N;
};

/** `use` of a test without `needs` and of a stack: the binding, or a tuple of bindings, typed per name. */
export interface UseBindings<B extends Bindings> {
  <N extends Names<B>>(name: N): Promise<Selected<B, N>[N]>;
  <const N extends readonly Names<B>[]>(
    names: N,
  ): Promise<{ [I in keyof N]: Selected<B, N[I]>[N[I]] }>;
}

type TestBindings<B extends Bindings> = Omit<Selected<B, Names<B>>, 'use'> & {
  readonly use: UseBindings<B>;
};

/** What `Tinfra.run` and `Tinfra.up` need: the bindings to acquire up front and a way to cancel. */
export interface StackOptions<N extends readonly string[] = readonly string[]> {
  /** Bindings acquired before anything runs, with what they need. Others are acquired when `use` asks for them. */
  readonly needs: N;
  /** Aborting tears everything down; `run` then rejects with the abort reason. SIGINT and SIGTERM do the same. */
  readonly signal?: AbortSignal;
}

/** What the callback of `Tinfra.run` and the handle of `Tinfra.up` give: the same `use` a test gets outside `needs`. */
export interface StackUse<B extends Bindings> {
  /** Returns the binding (or the tuple of bindings) once acquired, typed per name. */
  readonly use: UseBindings<B>;
}

/** A running stack: `use` its bindings, then `stop` it (or `await using`). */
export interface StackHandle<B extends Bindings> extends StackUse<B>, AsyncDisposable {
  /** Releases everything in reverse order and throws what failed to release. Calling it again returns the same result. */
  stop(): Promise<void>;
}

/** Declares one test with inferred or explicitly selected bindings. */
export interface TinfraRegister<B extends Bindings, O extends object> {
  <const N extends readonly Names<B>[]>(
    name: string,
    options: TinfraTestOptions<N, O>,
    fn: (values: Selected<B, N[number]>, context: TestContext) => unknown,
  ): void;
  /** Infer the callback bindings with `tinfra test`, or use the standalone `use` helper. */
  (name: string, fn: (values: TestBindings<B>, context: TestContext) => unknown): void;
}

/** `test` of a project: declare tests that use its bindings. `skip` and `only` work as in the runner. */
export interface TinfraTest<B extends Bindings, O extends object> extends TinfraRegister<B, O> {
  readonly skip: TinfraRegister<B, O>;
  readonly only: TinfraRegister<B, O>;
}

/**
 * What a `Tinfra` offers once it is described: start it, acquire its resources for other processes,
 * open scopes, connect it to a test runner or read the schema of a database.
 *
 * @typeParam B - The bindings declared so far; see `Tinfra`.
 */
export interface Running<B extends Bindings> {
  /**
   * Acquires the named bindings and everything they need, opens the session, suite and test scopes
   * at once, and returns the values.
   *
   * It is the shortest way to use a project from any runner. Release happens when the result is
   * disposed (`await using`), in reverse order of acquisition, even if the test failed.
   *
   * @param names - What to start. Only these, and what they need, are acquired.
   * @param options - Cancellation.
   * @returns The requested values by name, plus `[Symbol.asyncDispose]`.
   * @throws If a name is not bound, or a resource fails to start (a `ResourceError` whose `id` and
   * `phase` say which and when; what had started is released first). A failure of a service after
   * `start` returned is reported when the result is disposed.
   * @example
   * ```ts
   * test('creates a user', async () => {
   *   await using env = await t.start(['api', 'db']);
   *   await fetch(`${env.api.url}/users`, { method: 'POST' });
   * });
   * ```
   */
  start<const N extends readonly Names<B>[]>(
    names: N,
    options?: StartOptions,
  ): Promise<Selected<B, N[number]> & AsyncDisposable>;
  /**
   * Acquires shared resources for a process that runs tests elsewhere.
   *
   * Pass the `outputs` to the workers, which attach with `session(names, { outputs })`. Each worker
   * starts its own dependents of isolated bindings in the corresponding suite or test scope.
   *
   * @param names - Bindings to acquire, with what they need; every resource when omitted.
   * @param options - Cancellation.
   * @returns The outputs to hand over, and `close()` (or `await using`) to release.
   * @throws Like `Tinfra.start`.
   * @example
   * ```ts
   * await using host = await t.host();
   * await runTests({ provide: { outputs: host.outputs } });
   * ```
   */
  host(
    names?: readonly Names<B>[],
    options?: Pick<StartOptions, 'signal' | 'onProgress'>,
  ): Promise<Host>;
  /**
   * Opens the longest-lived scope: acquires the resources `names` need and builds their session
   * values. Open shorter-lived scopes inside it with `SessionScope.suite` and `.test`.
   *
   * It is what a test-runner integration uses: one session per run, a suite scope per file, a test
   * scope per test.
   *
   * @param names - The bindings to open. Include everything any test inside will ask for.
   * @param options - Cancellation, and `outputs` to attach to resources a `Tinfra.host` already
   * acquired instead of acquiring them.
   * @returns The session scope. Close it (or `await using`) to release everything.
   * @throws Like `Tinfra.start`.
   * @example
   * ```ts
   * await using session = await t.session(['db', 'users']);
   * const suite = await session.suite(['db', 'users']);
   * const test = await suite.test(['users']);
   * await test.close();
   * ```
   */
  session<const N extends readonly Names<B>[]>(
    names: N,
    options?: StartOptions,
  ): Promise<SessionScope<B, N[number]>>;
  /**
   * Connects the project to a test runner and returns its `test` function.
   *
   * @typeParam O - The runner's own per-test options, which `test` accepts next to `needs`.
   * @param runner - The runner: `vitest` from `tinfra/vitest`, or your own {@link Runner}.
   * @returns A `test` function. Destructure the bindings in an inline callback in the same file.
   * @throws When a test runs outside `tinfra test`: the resources would not exist.
   * @remarks `tinfra test` acquires the resources once; each file opens its own suite scope and each
   * test its own test scope, closed when it ends. The callback receives the bindings, not the
   * runner's context. Concurrent tests are not offered.
   * @example
   * ```ts
   * const test = t.test(vitest);
   * test('creates a user', async ({ api }) => {
   *   const response = await fetch(`${api.url}/users`, { method: 'POST' });
   *   if (response.status !== 201) throw new Error('User not created');
   * });
   * ```
   */
  test<O extends object>(runner: Runner<O>): TinfraTest<B, O>;
  /**
   * Reads the schema of a database resource and writes it as `<dir>/<name>/schema.ts`.
   *
   * Starts the resource, runs its migration, reads its catalog and releases it; compilation never does.
   *
   * @param name - A bound resource that offers a schema, such as `postgres({ migrate })`.
   * @param options - Where to write, `check` to only compare, and cancellation.
   * @returns The file, the schema, and `stale` when `check` found the file missing or different.
   * @throws If the binding offers no schema, the migration fails, or the resource fails to start.
   * @example
   * ```ts
   * const { stale } = await t.introspect('db', { dir: '.tinfra', check: true });
   * ```
   */
  introspect(name: Names<B>, options: IntrospectOptions): Promise<IntrospectResult>;
  /**
   * Removes the containers that earlier runs left behind and whose process no longer exists; the
   * same sweep a session does when it starts (`tinfra clean`).
   *
   * @param options - `signal`: cancels the sweep; by default it gives up after 30 s.
   * @returns The ids of the containers it removed.
   * @throws If no container platform is registered with `use`.
   */
  clean(options?: Pick<StartOptions, 'signal'>): Promise<readonly string[]>;
  /**
   * Acquires `needs`, runs `fn`, and always releases everything afterwards: after a return, a throw,
   * an abort, SIGINT or SIGTERM. It is the way to use a project from a script that is not a test.
   *
   * Acquisition is the one of a test without `needs`: `needs` and what they need are acquired up
   * front; `use` acquires anything else on first ask.
   *
   * @param options - `needs` to acquire first, and `signal` to cancel.
   * @param fn - Receives `use`, typed like the one tests get.
   * @returns What `fn` returned.
   * @throws What `fn` or the acquisition threw, or the reason of the abort, after the release; if the
   * release itself fails, that error.
   * @example
   * ```ts
   * const answered = await t.run({ needs: ['api', 'db'] }, async ({ use }) => {
   *   const [api] = await use(['api', 'db']);
   *   return (await fetch(`${api.url}/health`)).status;
   * });
   * ```
   */
  run<const N extends readonly Names<B>[], R>(
    options: StackOptions<N>,
    fn: (stack: StackUse<B>) => R | Promise<R>,
  ): Promise<Awaited<R>>;
  /**
   * Acquires `needs` and keeps them until `stop()` or `await using`, for interactive sessions.
   *
   * @param options - Like {@link Running.run}. Aborting, SIGINT or SIGTERM stop it; the signals are
   * then raised again so the process ends as it would have.
   * @returns `use`, an idempotent `stop()` and `[Symbol.asyncDispose]`.
   * @throws Like `Tinfra.run`; what had been acquired is released first.
   * @example
   * ```ts
   * await using lab = await t.up({ needs: ['core'] });
   * const core = await lab.use('core');
   * ```
   */
  up<const N extends readonly Names<B>[]>(options: StackOptions<N>): Promise<StackHandle<B>>;
}
