import { TinfraError } from '../errors';
import { cleanLeftovers } from './clean';
import type { GeneratorCapability, Importer, MissingBinary, Plugin, Resource } from '../resources';
import { missingFor, onDemand, openSession, planHost, serveHost, sessionState } from './core';
import { plain, standalone, testFiles } from './scope-object';
import type { ClientOptions } from './clients';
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
  Handles,
  Names,
  Overrides,
  Requested,
  Selected,
  ScopeKind,
  StartOptions,
  ValueBinding,
  ValueOptions,
  Values,
  SessionScope,
  Running,
} from './types';
import type {
  Admitted,
  BindingOptions,
  BindOptions,
  Bound,
  Checked,
  Replaced,
  Reserved,
  Suggested,
  Tinfra,
  WebBindingMetadata,
} from './types';
import { introspectWithHost, schemaOf } from './introspect';
import type { IntrospectOptions, IntrospectResult } from './introspect';
import { createTest, runOf, startOf } from './runner';
import type { TinfraTest, Runner } from './types';

/** `plain`, typed as the session of the names it was opened with. */
function sessionScope<B extends Bindings, N extends readonly Names<B>[]>(
  open: Open,
): SessionScope<B, N[number], Requested<Selected<B, N[number], 'session'>, N>>;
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

  // The types say what the options make of the binding; at run time they are all one entry.
  bind<const Name extends string, R extends Resource>(
    name: Name & Reserved<R>,
    definition: R | ((handles: Handles<B>) => R),
  ): Root<B & { readonly [K in Name]: BoundResource<R> }>;
  bind<const Name extends string, R extends Resource, const O extends BindOptions>(
    name: Name & Reserved<R>,
    definition: R | ((handles: Handles<B>) => R),
    options: O & Suggested<R> & Admitted<R, O>,
  ): Root<B & { readonly [K in Name]: Bound<R, O> }>;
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
    const Needs extends readonly (keyof Values<B, S> & string)[] = [],
    V = unknown,
  >(
    name: Name,
    factory: (values: Requested<Values<B, S>, Needs>) => V | Promise<V>,
    options: ValueOptions<S, Needs, Awaited<V>>,
  ): Root<B & { readonly [K in Name]: ValueBinding<Awaited<V>, S> }>;
  value(name: string, factory: unknown, options: ValueOptions<ScopeKind, readonly string[]>) {
    return inheritOutput(this, new Root(declareValue(this.#state, name, factory, options)));
  }

  with<const V extends Overrides<B>>(
    overrides: Checked<B, V>,
    options?: { readonly plugins?: readonly Plugin[] },
  ): Root<Replaced<B, V>>;
  with(
    overrides: Readonly<Record<string, unknown>>,
    options: { readonly plugins?: readonly Plugin[] } = {},
  ) {
    return inheritOutput(this, new Root(override(this.#state, overrides, options.plugins)));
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
      host: (names, options = {}) => serveHost(this.#state, names, options),
      session: async <const N extends readonly Names<B>[]>(names: N, options?: StartOptions) =>
        sessionScope<B, N>(
          await openSession(sessionState(this.#state, this), names, options ?? {}),
        ),
    };
  }

  test<O extends object>(runner: Runner<O>): TinfraTest<B, O> {
    const local = (connection: string | undefined) =>
      onDemand(sessionState(this.#state, this), { retries: false, connection });
    const files = testFiles<B>(() => sessionState(this.#state, this));
    return createTest(files, runner, local, hookTimeoutMs(this.#state));
  }

  clean(options: Pick<StartOptions, 'signal'> = {}): Promise<readonly string[]> {
    return cleanLeftovers(this.#state, options.signal);
  }

  async introspect(name: Names<B>, options: IntrospectOptions): Promise<IntrospectResult> {
    // Reads the ordinary target: an isolated copy and its migration would be wasted work.
    const isResource = this.#state.entries.get(name)?.kind === 'resource';
    const host = planHost(withoutIsolation(this.#state), isResource ? [name] : []);
    const source = schemaOf(name, host.resources);
    const { signal, cwd: migrationCwd } = options;
    return introspectWithHost(source, { name, ...options }, () =>
      host.acquire({ migrationCwd, ...(signal ? { signal } : {}) }),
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
