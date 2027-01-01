import type {
  Bindings,
  Host,
  Names,
  Requested,
  Selected,
  SessionScope,
  StartOptions,
} from './bindings';
import type { IntrospectOptions, IntrospectResult } from '../introspect';
import type { Runner } from './adapter';

/** Options of a test declared through {@link TinfraTest}: the runner's own, plus the bindings it uses. */
export type TinfraTestOptions<N extends readonly string[], O extends object> = O & {
  /** The bindings the test receives, and what they need. Only these are opened. */
  readonly needs: N;
};

/** `get`, as `Running.start` declares it inline: a consumer's declarations cannot name it. */
export type Get<B extends Bindings> = Awaited<ReturnType<Running<B>['start']>>['get'];

/** What a test gets besides its bindings, as its second argument. */
export interface TestContext<B extends Bindings = Bindings> {
  /** Aborts when the runner stops the test, for example on a timeout. Never does if the runner cannot tell. */
  readonly signal: AbortSignal;
  /**
   * Acquires, on first ask, any binding of the project in the scope of the test: one, or a tuple of
   * them in the order asked. What the test already has is returned as it is.
   */
  readonly get: Get<B>;
}

/** What `Tinfra.start` and `Tinfra.run` need. */
interface Selection<N extends readonly string[]> {
  /** Bindings acquired up front, with what they need; `[]` acquires nothing yet. */
  readonly needs: N;
  /** Aborting releases everything; also while it is being acquired. */
  readonly signal?: AbortSignal;
}

/**
 * Declares one test. Without `needs`, it gets the bindings its callback destructures in its first
 * parameter; `needs` says them instead.
 */
export interface TinfraRegister<B extends Bindings, O extends object> {
  (name: string, fn: (values: Selected<B, Names<B>>, context: TestContext<B>) => unknown): void;
  (
    name: string,
    options: O & { readonly needs?: never },
    fn: (values: Selected<B, Names<B>>, context: TestContext<B>) => unknown,
  ): void;
  <const N extends readonly Names<B>[]>(
    name: string,
    options: TinfraTestOptions<N, O>,
    fn: (values: Requested<Selected<B, N[number]>, N>, context: TestContext<B>) => unknown,
  ): void;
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
   * Acquires `needs` and what they need, and hands their owner to the caller.
   *
   * It is the way to use a project from a script or from any test runner. Bindings outside `needs`
   * are acquired when `get` asks for them. Release happens when the handle is disposed
   * (`await using`) or on `close()`, dependents first.
   *
   * @param options - `needs` to acquire first, and `signal` to cancel.
   * @returns `values` with exactly the bindings in `needs`, `get` for any binding of the project,
   * and an idempotent `close()`, which throws what failed to release only once.
   * @throws If a name is not bound, or a resource fails to start (a `ResourceError` whose `id` and
   * `phase` say which and when; what had started is released first). `close()` or the disposal
   * rejects with an `AggregateError` for failed `expect` checks, even for a single one.
   * @example
   * ```ts
   * await using lab = await t.start({ needs: ['api'] });
   * await fetch(`${lab.values.api.url}/users`, { method: 'POST' });
   * const db = await lab.get('db');
   * ```
   */
  start<const N extends readonly Names<B>[]>(
    options: Selection<N>,
  ): Promise<
    AsyncDisposable & {
      /**
       * The bindings named in `needs`; what they need is not included. A name that the type of
       * `needs` does not guarantee is optional.
       */
      readonly values: Requested<Selected<B, N[number]>, N>;
      /**
       * Acquires, on first ask, any binding of the project: one, or a tuple of them in the order
       * and with the repeats asked, typed per name.
       */
      readonly get: {
        <K extends keyof B & string>(name: K): Promise<Selected<B, K>[K]>;
        <const K extends readonly (keyof B & string)[]>(
          names: K,
        ): Promise<{ [I in keyof K]: Selected<B, K[I]>[K[I]] }>;
      };
      /** Releases everything. Calling it again, or disposing, does not report the failure twice. */
      readonly close: () => Promise<void>;
    }
  >;
  /**
   * Acquires `needs`, calls `fn`, and always releases everything afterwards: after a return, a
   * throw, an abort, SIGINT or SIGTERM.
   *
   * @param options - `needs` to acquire first, and `signal` to cancel.
   * @param fn - Receives the bindings named in `needs`, and a context with `get`, for any binding of
   * the project, and the `signal` that aborts when the run is cancelled.
   * @returns What `fn` returned.
   * @throws What `fn` or the acquisition threw, or the reason of the abort, after the release; if
   * only the release fails, that error, an `AggregateError` for failed `expect` checks.
   * @example
   * ```ts
   * const status = await t.run({ needs: ['api'] }, async ({ api }, { signal }) => {
   *   return (await fetch(`${api.url}/health`, { signal })).status;
   * });
   * ```
   */
  run<const N extends readonly Names<B>[], R>(
    options: Selection<N>,
    fn: (
      values: Requested<Selected<B, N[number]>, N>,
      context: { readonly get: Get<B>; readonly signal: AbortSignal },
    ) => R,
  ): Promise<Awaited<R>>;
  /** Manual ownership for integrations: every scope is opened and closed by hand. */
  readonly runtime: {
    /**
     * Shares resources with processes that run tests elsewhere. Each starts once, when a worker
     * first asks for it.
     *
     * Hand the `connection` to the workers, which attach with
     * `runtime.session(names, { connection })`. Each worker starts its own dependents of isolated
     * bindings in the corresponding suite or test scope.
     *
     * @param names - The bindings that workers may ask for, with what they need; every resource when
     * omitted.
     * @param options - `preload`: bindings to start before this resolves. Also cancellation and
     * progress.
     * @returns The `connection` to hand over, and `close()` (or `await using`) to release.
     * @throws Like `Tinfra.start` if the project cannot be hosted or a preload fails.
     * @example
     * ```ts
     * await using host = await t.runtime.host();
     * await runTests({ provide: { connection: host.connection } });
     * ```
     */
    host(
      names?: readonly Names<B>[],
      options?: Pick<StartOptions, 'signal' | 'onProgress'> & {
        readonly preload?: readonly Names<B>[];
      },
    ): Promise<Host>;
    /**
     * Opens the longest-lived scope: acquires the resources `names` need and builds their session
     * values. Open shorter-lived scopes inside it with `SessionScope.suite` and `.test`.
     *
     * It is what a test-runner integration uses: one session per run, a suite scope per file, a
     * test scope per test.
     *
     * @param names - The bindings to open now, with what they need. A scope inside may ask for more:
     * what the session shares is then opened by the session and released with it.
     * @param options - Cancellation, progress, and the `connection` of a `runtime.host`, which is then
     * asked for what is shared instead of acquiring it here.
     * @returns The session scope. Close it (or `await using`) to release everything.
     * @throws Like `Tinfra.start`.
     * @example
     * ```ts
     * await using session = await t.runtime.session(['db', 'users']);
     * const suite = await session.suite(['db', 'users']);
     * const test = await suite.test(['users']);
     * await test.close();
     * ```
     */
    session<const N extends readonly Names<B>[]>(
      names: N,
      options?: StartOptions,
    ): Promise<SessionScope<B, N[number], Requested<Selected<B, N[number], 'session'>, N>>>;
  };
  /**
   * Connects the project to a test runner and returns its `test` function.
   *
   * @typeParam O - The runner's own per-test options, which `test` accepts next to `needs`.
   * @param runner - The runner: `vitest` from `tinfra/vitest`, or your own {@link Runner}.
   * @returns A `test` function. Destructure the bindings in the first parameter of the callback,
   * pass `needs`, or ask `get`.
   * @throws When a test runs: if its first parameter does not say what it asks for and it has no
   * `needs`, or a resource it asks for cannot be acquired.
   * @remarks Only the tests that run acquire anything. Under `tinfra test` the run shares the
   * resources; without it each file acquires its own. Each file opens its own suite scope and each
   * test its own test scope, closed when it ends. Concurrent tests are not offered.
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
   * Starts the resource, which migrates a new database as any start does, reads its catalog and
   * releases it; compilation never does. A declared migration on data that may not be new, or on a
   * borrowed database, is rejected before anything starts.
   *
   * @param name - A bound resource that offers a schema, such as `postgres({ migrate })`.
   * @param options - Where to write, `check` to only compare, and cancellation.
   * @returns The file, the schema, and `stale` when `check` found the file missing or different.
   * @throws If the binding offers no schema, a migration may not run, or the resource fails to start.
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
}
