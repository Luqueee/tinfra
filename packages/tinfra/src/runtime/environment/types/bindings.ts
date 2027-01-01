import type { Handle, ImplicitClient, ProgressEvent, Resource } from '../../resources';

/**
 * How long a binding lives.
 *
 * - `session`: once per run. Infrastructure (databases, services) lives here.
 * - `suite`: once per test file.
 * - `test`: once per test; every test gets a fresh value.
 *
 * A binding may only use bindings that live at least as long as it does.
 */
export type ScopeKind = 'session' | 'suite' | 'test';

/** Type-level record of a bound resource: its outputs. Appears in the type of a {@link Tinfra}. */
export interface ResourceBinding<Outputs extends Record<string, string>> {
  readonly kind: 'resource';
  readonly outputs: Outputs;
}

/**
 * A bound resource that also hands the test a typed client; see `Tinfra.bind` with a `client`.
 * @typeParam Client - The type of the `client` the test receives next to the outputs.
 */
export interface ClientBinding<
  Outputs extends Record<string, string>,
  Client,
> extends ResourceBinding<Outputs> {
  readonly client: Client;
}

/** Type-level record of a bound value: its type and scope. Appears in the type of a {@link Tinfra}. */
export interface ValueBinding<Value, Kind extends ScopeKind> {
  readonly kind: 'value';
  readonly value: Value;
  readonly scope: Kind;
}

/** The bindings a {@link Tinfra} knows, by name. */
export type Bindings = Readonly<
  Record<string, ResourceBinding<Record<string, string>> | ValueBinding<unknown, ScopeKind>>
>;

/** The names bound in `B`. */
export type Names<B extends Bindings> = keyof B & string;

/** Scopes whose values a binding of scope `S` may use: its own and the longer-lived ones. */
type Visible<S extends ScopeKind> = S extends 'session'
  ? 'session'
  : S extends 'suite'
    ? 'session' | 'suite'
    : ScopeKind;

/** The outputs a resource exposes. */
export type OutputsOf<R> = R extends Resource<infer O> ? O : never;

/** What binding a local resource records: the view its leases carry. Nothing for any other. */
type LocalPart<R> = R extends {
  readonly provider: {
    readonly local: true;
    acquire(...args: never[]): Promise<{ readonly view: infer V extends object }>;
  };
}
  ? { readonly view: V }
  : unknown;

/** What a test receives from `R`: the view of a local resource, the outputs of any other. */
export type ViewOf<R> = LocalPart<R> extends { readonly view: infer V } ? V : OutputsOf<R>;

/** The record `bind` adds for a resource; its condition always holds, and hides an unexported name. */
export type BoundResource<R> = [R] extends [unknown]
  ? ResourceBinding<OutputsOf<R>> & LocalPart<R> & ImplicitClient<R>
  : never;

/** Refuses client options on a local resource: the test receives its view, not `{ url, client }`. */
export type NoLocalClient<R> =
  unknown extends LocalPart<R> ? unknown : { readonly localResourceTakesNoClient: never };

/**
 * Typed stand-ins for the resources bound so far.
 *
 * A resource factory receives them and turns them into `ref(handle, 'output')` inputs; a misspelled
 * name or output does not compile.
 */
export type Handles<B extends Bindings> = {
  readonly [
    K in keyof B as B[K] extends ResourceBinding<Record<string, string>> ? K : never
  ]: B[K] extends ResourceBinding<infer O> ? Handle<O> : never;
};

/** The `client` and the named `clients` of a binding, whichever it declares. */
type ClientsOf<Binding> = (Binding extends { readonly client: infer C }
  ? { readonly client: C }
  : unknown) &
  (Binding extends { readonly clients: infer M } ? { readonly clients: M } : unknown);

/**
 * What a binding yields to the test: the outputs of a resource (the view, for a local one), or the
 * value its factory built.
 */
export type ValueOf<Binding, S extends ScopeKind = 'test'> =
  Binding extends ResourceBinding<infer O>
    ? Binding extends { readonly view: infer View }
      ? View
      : Readonly<O> &
          (Binding extends { readonly clientScope: 'test' }
            ? S extends 'test'
              ? ClientsOf<Binding>
              : unknown
            : ClientsOf<Binding>)
    : Binding extends ValueBinding<infer V, ScopeKind>
      ? V
      : never;

/** A binding as a longer-lived factory sees it: its clients, not a test's views of them. */
type Behind<B> = B extends { readonly unscoped: infer U } ? Omit<B, 'client' | 'clients'> & U : B;

/** The values a factory of scope `S` may be given: resources, and values that live at least as long. */
export type Values<B extends Bindings, S extends ScopeKind = 'test'> = {
  readonly [
    K in keyof B as B[K] extends ValueBinding<unknown, infer T>
      ? T extends Visible<S>
        ? K
        : never
      : K
  ]: ValueOf<S extends 'test' ? B[K] : Behind<B[K]>, S>;
};

/** The outputs of acquired resources by binding name; plain strings, so they can cross a process boundary. */
export type SessionOutputs = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** Options for opening a run. */
export interface StartOptions {
  /** Cancels the start, or a running session, and releases everything that was acquired. */
  readonly signal?: AbortSignal;
  /**
   * The `Host.connection` of a run. What the run shares is asked of that host, which starts it once
   * and releases it; this session only starts and releases what is its own, such as copies of
   * isolated resources.
   */
  readonly connection?: string;
  /** Called while resources are acquired, for example with the lines of an image build. */
  readonly onProgress?: (event: ProgressEvent) => void;
}

/** What `Scope.close` accepts. */
export interface CloseOptions {
  /** The code that used the scope failed: bindings declared with `keep: 'on-failure'` keep their data and `expect` checks are skipped. */
  readonly failed?: boolean;
  /** What to call the failed test in the report of what was kept. */
  readonly name?: string;
}

/** Resources that a process shares with others; see `Tinfra.runtime.host`. */
export interface Host extends AsyncDisposable {
  /** What the workers attach with, as `StartOptions.connection`; a secret of this run. */
  readonly connection: string;
  /**
   * Checks the `expect` of the resources, releases them in reverse order, and throws what failed.
   * `failed: true` skips the checks: the run already failed. Calling it again returns the same result.
   */
  close(options?: CloseOptions): Promise<void>;
  /** Describes the isolated copies that still exist, such as the ones kept after a failed test. */
  kept(): Promise<readonly string[]>;
}

/** The values of the requested names `N`, typed per binding. */
export type Selected<B extends Bindings, N extends string, S extends ScopeKind = 'test'> = {
  readonly [K in N & keyof B]: ValueOf<B[K], S>;
};

type IsUnion<T, Whole = T> = T extends unknown ? ([Whole] extends [T] ? false : true) : never;
type One<Name> = IsUnion<Name> extends true ? never : Name;
/** The names a list certainly holds: a position with a single name, before or after any rest. */
type Certain<N> = N extends readonly [infer Head, ...infer Rest]
  ? One<Head> | Certain<Rest>
  : N extends readonly [...infer Rest, infer Last]
    ? One<Last> | Certain<Rest>
    : never;

/**
 * `V` as the list `N` asks for it: required where a name is certainly asked, optional where it may
 * be. A union of lists gives one member per list, where what only the others ask for is absent.
 */
export type Requested<
  V,
  N extends readonly string[],
  All extends string = N[number],
> = N extends unknown
  ? Flat<
      Partial<Pick<V, N[number] & keyof V>> &
        Pick<V, Certain<N> & keyof V> & { readonly [K in Exclude<All, N[number]>]?: never }
    >
  : never;
type Flat<T> = { [K in keyof T]: T[K] } & {};

declare const none: unique symbol;

/** The bindings of a project that has bound nothing yet. */
export type NoBindings = { readonly [none]: never };

/**
 * One open level of a run. Closing it releases what it opened, in reverse order.
 *
 * @remarks `AsyncDisposable`: `await using scope = await t.runtime.session([...])` closes it for you.
 */
export interface Scope<
  B extends Bindings,
  N extends string,
  S extends ScopeKind = 'test',
  V = Selected<B, N, S>,
> extends AsyncDisposable {
  /** Which level this is. */
  readonly kind: S;
  /** The requested bindings that exist at this level or an enclosing one. */
  readonly values: V;
  /**
   * Closes the open scopes inside this one, then releases what this one opened, in reverse order.
   * Calling it again returns the same result. If several cleanups fail, the errors are aggregated.
   *
   * @param options - `failed: true` keeps the data of bindings declared with `keep: 'on-failure'`.
   */
  close(options?: CloseOptions): Promise<void>;
}

/** The longest-lived scope, opened with `Tinfra.runtime.session`: one per run. */
export interface SessionScope<
  B extends Bindings,
  N extends string,
  V = Selected<B, N, 'session'>,
> extends Scope<B, N, 'session', V> {
  /**
   * Opens the scope of one test file inside this session. It builds only the `suite` values and
   * reuses what the session shares.
   *
   * @param names - The bindings wanted. What the session shares and has not opened is acquired now;
   * attached to a host, their resources must be in its outputs.
   * @returns The suite scope; close it (or `await using`) when the file ends.
   * @throws If a resource fails to start.
   * @example
   * ```ts
   * const suite = await session.suite(['db', 'users']);
   * ```
   */
  suite<const M extends readonly Names<B>[]>(
    names: M,
  ): Promise<SuiteScope<B, M[number], Requested<Selected<B, M[number], 'suite'>, M>>>;
  /**
   * Opens the scope of one test directly inside this session; every `test` value is built fresh.
   *
   * @param names - The bindings wanted, acquired like those of {@link SessionScope.suite}.
   * @returns The test scope; close it when the test ends.
   * @throws Like {@link SessionScope.suite}, and if a `suite` value is needed: only a suite opens it.
   */
  test<const M extends readonly Names<B>[]>(
    names: M,
  ): Promise<Scope<B, M[number], 'test', Requested<Selected<B, M[number]>, M>>>;
}

/** The scope of one test file, opened with `SessionScope.suite`. */
export interface SuiteScope<
  B extends Bindings,
  N extends string,
  V = Selected<B, N, 'suite'>,
> extends Scope<B, N, 'suite', V> {
  /**
   * Opens the scope of one test: every `test` value is built fresh and released with it.
   *
   * @param names - The bindings wanted. What the session shares and has not opened is acquired now.
   * @returns The test scope; close it (or `await using`) when the test ends.
   * @throws If a `suite` value is needed that this suite did not name, or a resource fails to start.
   * @example
   * ```ts
   * const test = await suite.test(['user']);
   * ```
   */
  test<const M extends readonly Names<B>[]>(
    names: M,
  ): Promise<Scope<B, M[number], 'test', Requested<Selected<B, M[number]>, M>>>;
}
