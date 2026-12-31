import type { Plugin } from '../../resources';
import type { Bindings, Overrides } from './bindings';

/** How a project is derived from another without adding a binding. */
export interface TinfraDerivation<B extends Bindings, Description> {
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
   * A child that explicitly redefines bindings, and optionally capabilities, by name. The parent is
   * unchanged, and every dependent follows the redefinition because references are by name.
   *
   * @param overrides - New definitions by name: a resource or factory for a resource, a factory for
   * a value (its scope and `needs` are kept). The new resource is not required to have the same
   * outputs in the types; a missing output is reported when it is planned, naming the binding.
   * @param options - `plugins` replace capabilities in the child.
   * @returns The child.
   * @throws If a name is not bound, or the definition does not fit the kind of binding.
   * @example
   * ```ts
   * const staging = t.with({ db: external({ url: process.env.DATABASE_URL ?? '' }) });
   * ```
   */
  with(overrides: Overrides<B>, options?: { readonly plugins?: readonly Plugin[] }): Description;
  /**
   * Passes this description to `fn` and returns its result, so helpers that each add bindings read in
   * application order. Each step is checked against the previous result, like `step2(step1(t))`.
   * `fn` runs once, synchronously, with this same instance; nothing is copied or changed. `R` is free.
   * @example tinfra.use(docker()).pipe(withDb).pipe(withApi)
   */
  pipe<R>(fn: (self: this) => R): R;
}
