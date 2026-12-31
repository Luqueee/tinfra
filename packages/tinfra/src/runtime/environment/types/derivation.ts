/** How a project is derived from another without changing a binding. */
export interface TinfraDerivation<Description> {
  /**
   * The same project with other settings; this one is unchanged. Every project derived from the
   * result keeps them, and `include` keeps those of the project that includes.
   *
   * @param settings - `cleanupTimeoutMs` is the one deadline for releasing everything a run, a test
   * or a session started, counted from the start of the cleanup: 60 000 ms by default, a positive
   * integer of at most 2 147 478 647. The `expect` checks do not count against it. `project.test`
   * gives the runner's `afterAll` that time plus 5 000 ms, so that this failure arrives before the
   * runner's own; the maximum leaves room for that margin in a timer.
   * @throws `RangeError` if it is out of range.
   * @example
   * ```ts
   * export default tinfra.configure({ cleanupTimeoutMs: 90_000 }).use(docker());
   * ```
   */
  configure(settings: { readonly cleanupTimeoutMs?: number }): Description;
  /**
   * Passes this description to `fn` and returns its result, so helpers that each add bindings read in
   * application order. Each step is checked against the previous result, like `step2(step1(t))`.
   * `fn` runs once, synchronously, with this same instance; nothing is copied or changed. `R` is free.
   * @example tinfra.use(docker()).pipe(withDb).pipe(withApi)
   */
  pipe<R>(fn: (self: this) => R): R;
}
