import type { Importer, Plugin, Resource } from '../../resources';
import type { Admitted, BindOptions, Bound, Reserved, Suggested } from './admission';
import type {
  Bindings,
  BoundResource,
  Handles,
  NoBindings,
  Requested,
  ScopeKind,
  ValueBinding,
  Values,
} from './bindings';
import type { TinfraInspection, ValueOptions } from './options';
import type { TinfraTesting, Running } from './runner';
import type { Checked, Overrides, Replaced, TinfraDerivation } from './derivation';

/**
 * An immutable project description: capabilities, resources and values, composed by name.
 *
 * Methods return new descriptions; importing starts nothing. Resources start through `start`, `run`
 * or `runtime`.
 *
 * @typeParam B - The bindings declared so far. It grows with every `bind`, which is what types
 * `start({ needs: ['api'] })` and the handles of the next factory.
 * @example
 * ```ts
 * const t = tinfra
 *   .use(docker())
 *   .bind('db', postgres())
 *   .bind('api', ({ db }) =>
 *     service({ command: ['./api'], env: { DATABASE_URL: ref(db, 'url') }, ready: { type: 'http', path: '/health' } }),
 *   );
 *
 * await using lab = await t.start({ needs: ['api'] });
 * ```
 */
export interface Tinfra<B extends Bindings = NoBindings>
  extends Running<B>, TinfraInspection, TinfraTesting<Tinfra<B>>, TinfraDerivation<Tinfra<B>> {
  /**
   * Registers a platform capability, such as where containers run.
   *
   * @param plugin - A capability plugin, for example `docker()` from `tinfra`.
   * @returns A new `Tinfra` with the capability; this one is unchanged.
   * @throws If the capability is already registered here. A child made with `Tinfra.with` can replace it.
   */
  use(plugin: Plugin): Tinfra<B>;
  /**
   * Declares a resource under a name, optionally with the typed clients the test receives.
   *
   * @param name - Unique in this scope; it is the key of the resource in `start` results and errors.
   * @param definition - The resource, or a factory that receives the handles of the resources bound
   * before it. A factory is where `ref(handle, 'output')` dependencies are written; it runs when
   * a session opens, so keep it a pure description.
   * @param options - What the test receives and how long the resource lives:
   *
   * - `client`: the primary client, `(outputs, { signal }) => Promise<Client>`. Its siblings build
   *   it from what the resource declares instead: `schema` for typed reads of a database,
   *   `store: true` for a key-value store and
   *   `documents: { database, collections? }` for a document database. At most one of them.
   * - `clients`: more client factories, each under its alias in `clients`. A factory that states an
   *   `endpoint` needs a resource that offers it, `url` when it names none.
   * - `clientScope: 'test'`: every client is built per test.
   * - `isolate: 'test' | 'suite'` gives each test, or each test file, a private copy of a resource
   *   that holds data; its owned dependents start in the same scope. `keep: 'on-failure'` (needs
   *   `isolate`) keeps the copy of a failed test. `fresh` starts a new instance instead.
   * - `startupTimeoutMs`, `expect`, `source` and `openapi`.
   *
   * `http.bind(contract)` is a client factory for a manual or standalone generated contract, and
   * `http.bindGenerated()` one for the contract that `tinfra generate` writes from `source`.
   *
   * `with` keeps all of them and asks them of the replacement.
   * @returns A new `Tinfra` that knows the name, the resource's outputs and the clients.
   * @throws If the name is already bound; redefine it in a child with `Tinfra.with`. Using the binding
   * later fails if the resource cannot satisfy an option, before anything starts.
   * A value cannot depend on a binding that changes in a shorter scope.
   * @example
   * ```ts
   * tinfra
   *   .bind('db', postgres(), { schema, isolate: 'test' })
   *   .bind('api', ({ db }) => service({ ..., env: { DB: ref(db, 'url') } }), { client: http.bind(contract) });
   * ```
   */
  bind<const Name extends string, R extends Resource>(
    name: Name & Reserved<R>,
    definition: R | ((handles: Handles<B>) => R),
  ): Tinfra<B & { readonly [K in Name]: BoundResource<R> }>;
  // Required here: next to `undefined`, a variable of a union type is inferred as one of its members.
  bind<const Name extends string, R extends Resource, const O extends BindOptions>(
    name: Name & Reserved<R>,
    definition: R | ((handles: Handles<B>) => R),
    options: O & Suggested<R> & Admitted<R, O>,
  ): Tinfra<B & { readonly [K in Name]: Bound<R, O> }>;
  /**
   * A child that explicitly redefines bindings, and optionally capabilities, by name. The parent is
   * unchanged, and every dependent follows the redefinition because references are by name.
   *
   * @param overrides - New definitions by name: a resource or factory for a resource, a factory for
   * a value (its scope and `needs` are kept). A resource binding keeps its clients and options and
   * takes the outputs of the replacement, which must satisfy them. It need not keep every output:
   * one that another binding still reads is reported when it is planned, naming the binding.
   * @param options - `plugins` replace capabilities in the child.
   * @returns The child.
   * @throws If a name is not bound, or the definition does not fit the kind of binding.
   * @example
   * ```ts
   * const staging = t.with({ db: external({ url: process.env.DATABASE_URL ?? '' }) });
   * ```
   */
  with<const V extends Overrides<B>>(
    overrides: Checked<B, V>,
    options?: { readonly plugins?: readonly Plugin[] },
  ): Tinfra<Replaced<B, V>>;
  /**
   * Declares a value built in the test process: a database helper, a generated client, a fake clock.
   *
   * The factory runs once per instance of its scope and receives exactly the bindings in `needs`.
   * When its scope closes the value is cleaned up with `dispose`, or, if that is omitted, with its own
   * `[Symbol.asyncDispose]` or `[Symbol.dispose]`.
   *
   * @param name - Unique in this scope.
   * @param factory - Builds the value; may be async.
   * @param options - `scope` (`session`, `suite` or `test`), `needs` and an optional `dispose` that cleans the value up.
   * @returns A new `Tinfra` that knows the name, the value type and its scope.
   * @throws If the name is already bound, a need is not bound before this binding, or a need lives
   * shorter than this binding (a `suite` value cannot need a `test` value).
   * @remarks Values live in the test process. To influence a running service, pass configuration
   * through `env` or declare a fake service as a resource.
   * @example
   * ```ts
   * tinfra
   *   .bind('db', postgres())
   *   .value('users', ({ db }) => createUsersRepo(db.url), { scope: 'test', needs: ['db'] })
   *   .value('scratch', () => mkdtemp(join(tmpdir(), 'test-')), {
   *     scope: 'test',
   *     dispose: (dir) => rm(dir, { recursive: true, force: true }),
   *   });
   * ```
   */
  value<
    const Name extends string,
    const S extends ScopeKind,
    const Needs extends readonly (keyof Values<B, S> & string)[] = [],
    V = unknown,
  >(
    name: Name,
    factory: (values: Requested<Values<B, S>, Needs>) => V | Promise<V>,
    options: ValueOptions<S, Needs, Awaited<V>>,
  ): Tinfra<B & { readonly [K in Name]: ValueBinding<Awaited<V>, S> }>;
  /**
   * Binds every resource an importer describes, each under its own name.
   *
   * @typeParam I - The importer: each resource keeps its outputs and, for a local one, its view.
   * @param importer - What describes the resources, for example `compose('./compose.yaml')` from `tinfra`.
   * @returns A new `Tinfra` that knows every imported name.
   * @throws If an imported name is already bound.
   * @example
   * ```ts
   * tinfra.include(compose<Infra>('./compose.yaml')).bind('api', ({ db }) => service({ ..., env: { DB: ref(db, 'port') } }));
   * ```
   */
  include<const I extends Importer>(
    importer: I,
  ): Tinfra<
    B & { readonly [K in keyof I['resources'] & string]: BoundResource<I['resources'][K]> }
  >;
  /**
   * Adds every binding of another project under `prefix-`, so two projects can each have an `api`.
   * References between the included bindings follow the new names; the project itself is
   * unchanged and still works alone. A capability it registers is kept unless this one has it.
   *
   * @param prefix - Lowercase letters, digits and hyphens, starting with a letter.
   * @param project - The project to include, for example the default export of its configuration.
   * @returns A new `Tinfra` whose bindings are this one's and the project's, as `prefix-name`.
   * @throws If a prefixed name is already bound; the message names both.
   * @example
   * ```ts
   * export default tinfra.include('billing', billing).include('web', web);
   * ```
   */
  include<const P extends string, O extends Bindings>(
    prefix: P,
    project: Tinfra<O>,
  ): Tinfra<B & { readonly [K in keyof O & string as `${P}-${K}`]: O[K] }>;
}
