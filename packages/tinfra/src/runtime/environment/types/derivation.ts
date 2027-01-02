import type { BindingOptions } from './options';
import type { Resource } from '../../resources';
import type { Borrowed, Lacks, Reach, Refuse, Reserved } from './admission';
import type {
  Bindings,
  BoundResource,
  ClientBinding,
  Handles,
  Names,
  NoBindings,
  NoLocalClient,
  OutputsOf,
  ResourceBinding,
  Values,
} from './bindings';

/** What replaces a local resource has to hand out the same view. */
type LocalResource<View> = Resource<Record<string, string>, unknown, View>;

/** What `Tinfra.with` accepts: a new definition for any name already bound. */
export type Overrides<B extends Bindings> = {
  readonly [K in Names<B>]?: B[K] extends { readonly view: infer View }
    ? LocalResource<View> | ((handles: Handles<B>) => LocalResource<View>)
    : B[K] extends ResourceBinding<Record<string, string>>
      ? Resource | ((handles: Handles<B>) => Resource)
      : (values: Values<B>) => unknown;
};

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
   * `limits` caps each check that gets the `signal` of a test or faults of the project; it grants
   * nothing.
   * @throws `RangeError` if `cleanupTimeoutMs` is out of range.
   * @example
   * ```ts
   * export default tinfra.configure({ cleanupTimeoutMs: 90_000 }).use(docker());
   * ```
   */
  configure(settings: {
    readonly cleanupTimeoutMs?: number;
    readonly limits?: BindingOptions['limits'];
  }): Description;
  /**
   * Passes this description to `fn` and returns its result, so helpers that each add bindings read in
   * application order. Each step is checked against the previous result, like `step2(step1(t))`.
   * `fn` runs once, synchronously, with this same instance; nothing is copied or changed. `R` is free.
   * @example tinfra.use(docker()).pipe(withDb).pipe(withApi)
   */
  pipe<R>(fn: (self: this) => R): R;
}

type Replacement<X> = X extends (...args: never[]) => infer R ? R : X;

type Recheck<Old, R> = R extends Resource
  ? Reserved<R> &
      (Old extends { readonly requires: infer Q } ? Reach<R, Q> : unknown) &
      (Old extends { readonly isolates: true }
        ? Refuse<Lacks<R, 'isolation'>, 'cannotIsolate'> & Refuse<Borrowed<R>, 'cannotIsolate'>
        : unknown) &
      (Old extends { readonly freshens: true }
        ? Refuse<Borrowed<R>, 'cannotStartFresh'>
        : unknown) &
      (Old extends { readonly client: unknown } | { readonly clients: unknown }
        ? NoLocalClient<R>
        : unknown)
  : unknown;

/**
 * The overrides of `with`. Its name is what TypeScript infers `V` through when it compares two
 * declarations of `with`; written inline it would infer the whole intersection.
 */
export type Checked<B extends Bindings, V> = V & Rechecked<B, V>;

/** Asks each replacement of `V` for what its binding already needs, and refuses unbound names. */
export type Rechecked<B extends Bindings, V> = {
  readonly [K in keyof V]: K extends keyof B
    ? B[K] extends ResourceBinding<Record<string, string>>
      ? Recheck<B[K], Exclude<Replacement<V[K]>, undefined>>
      : unknown
    : never;
};

type OptionKey = 'clients' | 'unscoped' | 'clientScope' | 'isolates' | 'freshens' | 'requires';

type Kept<Old> = [Extract<keyof Old, OptionKey>] extends [never]
  ? unknown
  : Pick<Old, Extract<keyof Old, OptionKey>>;

/** The outputs and view of the replacement, with the clients and options of the binding. */
type Rebound<Old, R> = undefined extends R
  ? Old
  : Old extends ResourceBinding<Record<string, string>>
    ? R extends Resource
      ? ('~implicitClient' extends keyof Old
          ? BoundResource<R>
          : Old extends { readonly client: infer C }
            ? ClientBinding<OutputsOf<R>, C>
            : BoundResource<R>) &
          Kept<Old>
      : Old
    : Old;

/**
 * The bindings of the child `with` returns. Only the names are mapped: the key of `NoBindings` is
 * not exported, so a project that spelled it out could not emit its declarations.
 */
export type Replaced<B extends Bindings, V> = [keyof V] extends [never]
  ? B
  : NoBindings & {
      readonly [K in keyof B & string]: K extends keyof V ? Rebound<B[K], Replacement<V[K]>> : B[K];
    };
