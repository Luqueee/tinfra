import type { HttpClient } from '../../protocols/clients/http';
import type { HttpContract } from '../../protocols/contracts/http';
import { TinfraError } from '../errors';
import { cleanLeftovers } from './clean';
import type { RelationalClient, DatabaseSchema } from '../databases';
import type { GeneratorCapability, Importer, MissingBinary, Plugin, Resource } from '../resources';
import { hostState, missingFor, onDemand, openSession, sessionState } from './core';
import { plain, standalone, testFiles } from './scope-object';
import type { ClientOptions, Generated, KeyedClient, KeyedClientOf } from './clients';
import {
  check,
  configure,
  hookTimeoutMs,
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
  withImporter,
  withPlugin,
  withoutIsolation,
  type Open,
  type State,
} from './core';
import type {
  Bindings,
  BoundResource,
  ClientBinding,
  Handles,
  Names,
  OutputsOf,
  ScopeKind,
  StartOptions,
  ValueBinding,
  ValueOptions,
  Values,
  SessionScope,
  Running,
} from './types';
import type { BindingOptions, FactoryBindingOptions, Tinfra, WebBindingMetadata } from './types';
import { introspectWithHost, schemaOf } from './introspect';
import type { IntrospectOptions, IntrospectResult } from './introspect';
import { createTest, runOf, startOf } from './runner';
import type { TinfraTest, Runner } from './types';

/** `plain`, typed as the session of the names it was opened with. */
function sessionScope<B extends Bindings, K extends Names<B>>(open: Open): SessionScope<B, K>;
function sessionScope(open: Open) {
  return plain(open);
}

/**
 * The only `Tinfra`, a typed face over one immutable `State`. Deriving goes through `inheritOutput`
 * (`output` is assigned to the object) and running through `sessionState`; `B` is only for types.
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

  use(plugin: Plugin): Root<B> {
    return inheritOutput(this, new Root<B>(withPlugin(this.#state, plugin)));
  }

  // Each overload is one kind of client that `options` declares; at run time they are all one entry.
  bind<const Name extends string, R extends Resource>(
    name: Name,
    definition: R | ((handles: Handles<B>) => R),
    options?: BindingOptions,
  ): Root<B & { readonly [K in Name]: BoundResource<R> }>;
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

  include<const I extends Importer>(
    importer: I,
  ): Root<B & { readonly [K in keyof I['resources'] & string]: BoundResource<I['resources'][K]> }>;
  include<const P extends string, O extends Bindings>(
    prefix: P,
    project: Tinfra<O>,
  ): Root<B & { readonly [K in keyof O & string as `${P}-${K}`]: O[K] }>;
  include(source: string | Importer, project?: Tinfra<Bindings>) {
    if (typeof source !== 'string')
      return inheritOutput(this, new Root(withImporter(this.#state, source)));
    if (!(project instanceof Root))
      throw new TinfraError('invalid_binding', 'include() needs a project made with tinfra');
    return inheritOutput(this, new Root(include(this.#state, source, project.#state, project)));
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

  configure(settings: { readonly cleanupTimeoutMs?: number }): Root<B> {
    return inheritOutput(this, new Root<B>(configure(this.#state, settings)));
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

  /** A script that releases what it used; each one has its own owner. */
  readonly #script = () => onDemand(sessionState(this.#state, this), { listed: true });

  get start(): Running<B>['start'] {
    return startOf<B>(this.#script);
  }

  get run(): Running<B>['run'] {
    return runOf<B>(this.#script);
  }

  get runtime(): Running<B>['runtime'] {
    return {
      host: (names, options = {}) => hostState(this.#state, names, options),
      session: async <const N extends readonly Names<B>[]>(names: N, options?: StartOptions) =>
        sessionScope<B, N[number]>(
          await openSession(sessionState(this.#state, this), names, options ?? {}),
        ),
    };
  }

  test<O extends object>(runner: Runner<O>): TinfraTest<B, O> {
    const local = () => onDemand(sessionState(this.#state, this), { retries: false });
    const files = testFiles<B>(() => sessionState(this.#state, this));
    return createTest(files, runner, local, hookTimeoutMs(this.#state));
  }

  clean(options: Pick<StartOptions, 'signal'> = {}): Promise<readonly string[]> {
    return cleanLeftovers(this.#state, options.signal);
  }

  async introspect(name: Names<B>, options: IntrospectOptions): Promise<IntrospectResult> {
    const source = schemaOf(name, environment(this.#state)[name]);
    // Reads the shared resource: an isolated copy and its migration would be wasted work.
    const shared = new Root(withoutIsolation(this.#state));
    return introspectWithHost(source, { name, ...options }, () =>
      shared.runtime.host([name], options.signal ? { signal: options.signal } : {}),
    );
  }
}

/**
 * The immutable root of a Tinfra project. Start from it, add capabilities with `use`, resources with
 * `bind`, values with `value`, and run them with `start` or `run`.
 *
 * @example
 * ```ts
 * import { tinfra } from 'tinfra';
 *
 * export default tinfra.use(docker()).bind('db', postgres());
 * ```
 */
export const tinfra: Tinfra = new Root({ entries: new Map(), capabilities: {}, generators: [] });

/** Starts a self-contained resource, such as a database or a network. Release it with await using. */
export const open = standalone(tinfra);
