import type { HttpClient } from '../../protocols/clients/http';
import type { HttpContract } from '../../protocols/contracts/http';
import { TinfraError } from '../resources';
import { reapOrphans, reapStateDirectories } from '../resources/containers';
import type { RelationalClient, DatabaseSchema } from '../databases';
import type { GeneratorCapability, Importer, MissingBinary, Plugin, Resource } from '../resources';
import { hostState, missingFor, onDemand, openSession, sessionState, startScopes } from './core';
import { nested, plain } from './scope-object';
import type { ClientOptions, Generated, KeyedClient, KeyedClientOf } from './clients';
import {
  check,
  select,
  closure,
  declareValue,
  fromDefinition,
  inheritOutput,
  override,
  include,
  environment,
  generationCapabilities,
  answerSelection,
  sourceBindings,
  webBinding,
  withSource,
  withoutIsolation,
  type State,
} from './core';
import type {
  Bindings,
  ClientBinding,
  Handles,
  Host,
  Names,
  OutputsOf,
  ResourceBinding,
  ScopeKind,
  Selected,
  StartOptions,
  ValueBinding,
  ValueOptions,
  Values,
  SessionScope,
  StackHandle,
  StackOptions,
  StackUse,
} from './types';
import type { BindingOptions, FactoryBindingOptions, Tinfra, WebBindingMetadata } from './types';
import { introspectWithHost, type IntrospectOptions, type IntrospectResult } from './introspect';
import { createTest, runStack, upStack } from './runner';
import type { TinfraTest, Runner } from './types';

/**
 * The only implementation of `Tinfra`: a typed face over one immutable `State`, whose rules live in
 * `core`. Methods that describe (`use`, `bind`, `include`, `value`, `with`, `testing`) derive a new
 * `Root` through `inheritOutput`, because `output` is assigned to the object and is not in `State`.
 * Methods that run (`start`, `session`, `test`, `run`, `up`) begin with `sessionState`, which settles
 * that output. `B` exists only for the compiler; the untyped implementations follow the overloads.
 */
class Root<B extends Bindings> implements Tinfra<B> {
  readonly #state: State;

  constructor(state: State) {
    // `#state` is unreadable from another copy of tinfra, such as the one a config file loads.
    answerSelection(this, (names) => {
      const all = environment(state);
      return names ? select(all, closure(state, names).resources) : all;
    });
    this.#state = state;
  }

  use(plugin: Plugin): Root<B>;
  use<const O extends Record<string, Record<string, string>>>(
    importer: Importer<O>,
  ): Root<B & { readonly [K in keyof O & string]: ResourceBinding<O[K]> }>;
  use(source: Plugin | Importer) {
    return inheritOutput(this, new Root(withSource(this.#state, source)));
  }

  // Each overload is one kind of client that `options` declares; at run time they are all one entry.
  bind<const Name extends string, R extends Resource>(
    name: Name,
    definition: R | ((handles: Handles<B>) => R),
    options?: BindingOptions,
  ): Root<B & { readonly [K in Name]: ResourceBinding<OutputsOf<R>> }>;
  bind<
    const Name extends string,
    R extends Resource<{ readonly url: string }>,
    C extends HttpContract,
  >(
    name: Name,
    definition: R | ((handles: Handles<B>) => R),
    options: BindingOptions & { readonly contract: C },
  ): Root<B & { readonly [K in Name]: ClientBinding<OutputsOf<R>, HttpClient<C>> }>;
  bind<const Name extends string, R extends Resource<{ readonly url: string }>, Client>(
    name: Name,
    definition: R | ((handles: Handles<B>) => R),
    options: BindingOptions & { readonly contract: Generated<Client> },
  ): Root<B & { readonly [K in Name]: ClientBinding<OutputsOf<R>, Client> }>;
  bind<
    const Name extends string,
    R extends Resource,
    Client,
    const S extends 'test' | undefined = undefined,
  >(
    name: Name,
    definition: R | ((handles: Handles<B>) => R),
    options: FactoryBindingOptions<Client> & { readonly clientScope?: S },
  ): Root<
    B & {
      readonly [K in Name]: ClientBinding<OutputsOf<R>, Client> &
        (S extends 'test' ? { readonly clientScope: 'test' } : unknown);
    }
  >;
  bind<const Name extends string, R extends Resource, const S extends DatabaseSchema>(
    name: Name,
    definition: R | ((handles: Handles<B>) => R),
    options: BindingOptions & { readonly schema: S },
  ): Root<B & { readonly [K in Name]: ClientBinding<OutputsOf<R>, RelationalClient<S>> }>;
  /** Declares a key-value store (`store: true`) or a document database (`documents: { database, collections? }`) whose typed client the test receives: `{ url, client }`. */
  bind<const Name extends string, R extends Resource, const O extends BindingOptions & KeyedClient>(
    name: Name,
    definition: R | ((handles: Handles<B>) => R),
    options: O,
  ): Root<B & { readonly [K in Name]: ClientBinding<OutputsOf<R>, KeyedClientOf<O>> }>;
  bind(name: string, definition: unknown, options?: ClientOptions & BindingOptions) {
    check(this.#state, name, 'session', []);
    const entries = new Map(this.#state.entries);
    entries.set(name, fromDefinition(definition, options));
    return inheritOutput(this, new Root({ ...this.#state, entries }));
  }

  include<const P extends string, O extends Bindings>(
    prefix: P,
    project: Tinfra<O>,
  ): Root<B & { readonly [K in keyof O & string as `${P}-${K}`]: O[K] }> {
    if (!(project instanceof Root))
      throw new TinfraError('invalid_binding', 'include() needs a project made with tinfra');
    return inheritOutput(this, new Root(include(this.#state, prefix, project.#state, project)));
  }

  sources() {
    return sourceBindings(this.#state);
  }
  generators(): readonly GeneratorCapability[] {
    return generationCapabilities(this.#state);
  }
  webBinding(name: string): WebBindingMetadata | undefined {
    return webBinding(this.#state, name);
  }

  missingBinaries(names?: readonly string[]): readonly MissingBinary[] {
    return missingFor(this.#state, names);
  }

  value<
    const Name extends string,
    const S extends ScopeKind,
    const Needs extends readonly (keyof Values<B, S> & string)[],
    V,
  >(
    name: Name,
    factory: (values: Pick<Values<B, S>, Needs[number] & keyof Values<B, S>>) => V | Promise<V>,
    options: ValueOptions<S, Needs, Awaited<V>>,
  ): Root<B & { readonly [K in Name]: ValueBinding<Awaited<V>, S> }>;
  value(name: string, factory: unknown, options: ValueOptions<ScopeKind, readonly string[]>) {
    return inheritOutput(this, new Root(declareValue(this.#state, name, factory, options)));
  }

  with(
    overrides: Readonly<Record<string, unknown>>,
    options: { readonly plugins?: readonly Plugin[] } = {},
  ): Root<B> {
    return inheritOutput(this, new Root<B>(override(this.#state, overrides, options.plugins)));
  }

  pipe<R>(fn: (self: this) => R): R {
    return fn(this);
  }

  testing(): { readonly inferNeeds: boolean };
  testing(options: { readonly inferNeeds: boolean }): Root<B>;
  testing(options?: { readonly inferNeeds: boolean }) {
    if (options === undefined) return { inferNeeds: this.#state.testing?.inferNeeds ?? true };
    return inheritOutput(
      this,
      new Root<B>({ ...this.#state, testing: { inferNeeds: options.inferNeeds } }),
    );
  }

  start<const N extends readonly Names<B>[]>(
    names: N,
    options?: StartOptions,
  ): Promise<Selected<B, N[number]> & AsyncDisposable>;
  async start(names: readonly string[], options: StartOptions = {}): Promise<AsyncDisposable> {
    return startScopes(
      names,
      () => openSession(sessionState(this.#state, this), names, options),
      nested,
      options.signal,
    );
  }

  host(
    names?: readonly Names<B>[],
    options: Pick<StartOptions, 'signal' | 'onProgress'> = {},
  ): Promise<Host> {
    return hostState(this.#state, names, options);
  }

  session<const N extends readonly Names<B>[]>(
    names: N,
    options?: StartOptions,
  ): Promise<SessionScope<B, N[number]>>;
  async session(names: readonly string[], options: StartOptions = {}) {
    return plain(await openSession(sessionState(this.#state, this), names, options));
  }

  test<O extends object>(runner: Runner<O>): TinfraTest<B, O> {
    return createTest(this, runner, () => onDemand(sessionState(this.#state, this)));
  }

  run<const N extends readonly Names<B>[], R>(
    options: StackOptions<N>,
    fn: (stack: StackUse<B>) => R | Promise<R>,
  ): Promise<Awaited<R>> {
    return runStack(() => onDemand(sessionState(this.#state, this)), options, fn);
  }

  up<const N extends readonly Names<B>[]>(options: StackOptions<N>): Promise<StackHandle<B>> {
    return upStack(() => onDemand(sessionState(this.#state, this)), options);
  }

  async clean(options: Pick<StartOptions, 'signal'> = {}): Promise<readonly string[]> {
    const { containers } = this.#state.capabilities;
    await reapStateDirectories();
    if (containers)
      return reapOrphans(containers, { signal: options.signal ?? AbortSignal.timeout(30_000) });
    // A project of component resources alone has nothing left to do without a platform.
    const resources = Object.values(environment(this.#state));
    if (resources.some(({ provider }) => provider.kind === 'component')) return [];
    throw new TinfraError(
      'missing_capability',
      'No container platform is registered: tinfra.use(docker())',
    );
  }

  async introspect(name: Names<B>, options: IntrospectOptions): Promise<IntrospectResult> {
    const source = environment(this.#state)[name]?.schema;
    if (!source)
      throw new TinfraError('missing_schema', `"${name}" is not a resource that offers a schema`);
    // Reads the shared resource: an isolated copy and its migration would be wasted work.
    const shared = new Root(withoutIsolation(this.#state));
    return introspectWithHost(source, { name, ...options }, () =>
      shared.host([name], options.signal ? { signal: options.signal } : {}),
    );
  }
}

/**
 * The immutable root of a Tinfra project. Start from it, add capabilities with `use`, resources with
 * `bind`, values with `value`, and run them with `start` or `session`.
 *
 * @example
 * ```ts
 * import { tinfra } from 'tinfra';
 *
 * export default tinfra.use(docker()).bind('db', postgres());
 * ```
 */
export const tinfra: Tinfra = new Root({ entries: new Map(), capabilities: {}, generators: [] });
