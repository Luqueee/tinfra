# Public API: tinfra

<!-- Changes require maintainer review. -->

## Exports

````text
/**
 * Two operations to send at the same time, and how to see what they left.
 *
 * @remarks Preview: its API may change in a minor version.
 * @typeParam Given - What `given` returns; `undefined` without it.
 */
export interface AtOnceScenario<Given = undefined> {
    /** Creates the data that both operations touch. It is called with a new `id` for each attempt. */
    readonly given?: (id: string) => Given | Promise<Given>;
    /** Exactly two operations, by name. One is refused when it throws or returns a `Response`, or the answer of a typed client, that is not `ok`. */
    readonly run: Readonly<Record<string, (id: string, data: NoInfer<Given>) => unknown>>;
    /**
     * What a user can see of that data afterwards. It is called as soon as both operations have
     * answered: if the application finishes its work later, wait for that work here.
     */
    readonly read: (id: string, data: NoInfer<Given>) => unknown;
    /** How many times to try both at once. Default: 100. */
    readonly tries?: number;
    /**
     * An operation crashes when it gets a status of 500 or more, or when `fetch` gets no answer and
     * throws a `TypeError`. A crash fails the test, even if the result is right. Set `true` if your
     * application is expected to crash, for example on a conflict. A crash is then a refusal like
     * any other. Default: `false`.
     */
    readonly allowCrashes?: boolean;
    /** Stops the attempts, for example when the test times out. */
    readonly signal?: AbortSignal;
}

/**
 * Runs two different operations at the same time, and fails when the result is not what one after
 * the other would leave, whichever goes first. It also fails when an operation crashes, unless the
 * scenario has `allowCrashes`.
 *
 * @remarks Preview: its API may change in a minor version.
 * @example
 * await atOnce({
 *   given: (id) => createTeam(id, ['ana', 'leo']),
 *   run: {
 *     'ana leaves': (id, team) => leave(team, 'ana'),
 *     'leo leaves': (id, team) => leave(team, 'leo'),
 *   },
 *   read: (id, team) => membersOf(team),
 * });
 */
export declare function atOnce<Given = undefined>(scenario: AtOnceScenario<Given>): Promise<void>;

export declare function createHttpClient<const TContract extends HttpContract = Record<string, never>>(options: HttpClientOptions<TContract>): HttpClient<TContract>;

export type HttpRawResult = HttpResponseEvidence & {
    readonly requestValidation: 'valid' | 'skipped' | 'not-applicable';
    readonly responseValidation: {
        readonly ok: true;
        readonly data: unknown;
    } | {
        readonly ok: false;
        readonly error: HttpValidationError | HttpResponseParseError | HttpStatusError;
    };
};

/** Populated by the project's generated web model declarations. */
export interface WebModels {
}

/** Creates a test-scoped client factory without loading the generated model or launching a browser. */
export declare function webClient<Key extends Extract<keyof WebModels, string>>(options: {
    readonly driver: WebDriver;
    readonly model: Key;
    readonly root: URL;
}): (outputs: Readonly<Record<string, string>>, context: {
    readonly signal: AbortSignal;
    readonly outputRoot?: string;
    readonly outputProject?: string;
}) => Promise<WebClient<WebModels[Key]>>;

export declare function defineHttpContract<const TContract extends HttpContract>(contract: TContract): TContract;

/**
 * What the client does and what must be true in the end.
 *
 * @remarks Every attempt gets a new `id`, the same when its client tries again: send it to your
 * application to find later what belongs to the attempt.
 * @typeParam Data - The example or the variants.
 * @typeParam Given - What `given` returns; without it, `Data`.
 */
export interface SurvivalScenario<Data = undefined, Given = Data> {
    /** Normal data. Small changes to it are tried too: one number, text, boolean or list at a time. */
    readonly example?: Data;
    /** How many small changes to try. Default: 100. */
    readonly changes?: number;
    /** Repeats the small changes of an earlier report. Default: a different one each time. */
    readonly seed?: number;
    /** More data to try, by name. */
    readonly variants?: Readonly<Record<string, Data>>;
    /** Creates what must exist before. Nothing is broken here. */
    readonly given?: (id: string, data: Data) => Given | Promise<Given>;
    /** What the client does. Throwing, or a `Response` or typed client answer that is not `ok`, means that it saw an error. */
    readonly run: (id: string, data: NoInfer<Given>) => unknown;
    /** What must be true in the end. Throw or return `false` when it is not. */
    readonly check: (id: string, data: NoInfer<Given>) => unknown;
    /**
     * Lets `twice at once` pass when a client gets a status of 500 or more, or no answer, and `check`
     * holds. Default: `false`. A small change that crashes the application still breaks.
     */
    readonly allowCrashes?: boolean;
    /**
     * How long your application may take to recover, in milliseconds. Default: 5000. A lower value is
     * faster, but misses what the application does later than that.
     */
    readonly patience?: number;
    /** Stops trying when it aborts; pass the one of your test. */
    readonly signal?: AbortSignal;
}

/** One thing that was tried. */
export interface SurvivalTry {
    /** `example`, the name of the variant, or the small change: `total: 0`. */
    readonly variant: string;
    /** The small change to the example, if there was one. */
    readonly change?: {
        /** `items.0.price`, or empty when the example is a single value. */
        readonly field: string;
        readonly from: unknown;
        readonly to: unknown;
    };
    /** Absent when only the data changed. */
    readonly fault?: 'twice at once' | 'unreachable' | 'reply lost' | 'error 503';
    /** The call that was broken, if there was one. */
    readonly call?: {
        readonly service: string;
        /** The method and the path with its identifiers replaced: `POST /orders/:id/pay`. */
        readonly operation: string;
        /** 0 for the first call like this one in an attempt, 1 for the second. */
        readonly turn: number;
    };
    /**
     * `refused`: the application did not accept the changed data, which is not a failure. `skipped`: the
     * variant in `like` makes the same call and tried it. `missed`: the call to break did not happen
     * again. The last two were not tried.
     */
    readonly result: 'passed' | 'broken' | 'refused' | 'skipped' | 'missed';
    readonly like?: string;
    /** What was wrong, usually in the words of `check`, when the result is `broken`. */
    readonly wrong?: string;
    /** What each client saw, in order: a status, `ok` or the message of an error. */
    readonly clients: readonly string[];
}

/** Everything that `survives` tried. As text, a table and an explanation of what broke. */
export interface SurvivalReport {
    readonly tries: readonly SurvivalTry[];
    readonly broken: readonly SurvivalTry[];
    /** How long it all took, in whole milliseconds. */
    readonly durationMs: number;
    /** Pass it to `survives` to repeat the same small changes. Absent when there were none. */
    readonly seed?: number;
    toString(): string;
}

/** What `survives` rejects with, after trying everything, when something broke. */
export declare class Fragile extends TinfraError {
    readonly report: SurvivalReport;
    readonly code: 'fragile';
    constructor(report: SurvivalReport);
}

export type ManifestOperation = {
    readonly id: string;
    readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly path: string;
    readonly params?: readonly {
        readonly name: string;
        readonly schema: string;
    }[];
    readonly query?: readonly HeaderSpec[];
    readonly headers?: readonly HeaderSpec[];
    readonly body?: BodySpec;
    readonly responses: readonly {
        readonly status: number;
        readonly schema?: string;
    }[];
};

export type ManifestService = {
    readonly definitions: {
        readonly [name: string]: Json;
    };
    readonly operations: readonly ManifestOperation[];
};

/** A validated service manifest carrying the generated client type. */
export interface Generated<Client> {
    readonly [generatedBrand]: true;
    readonly service: ManifestService;
    readonly client?: Client;
}

/**
 * Validates a generated service manifest for `Tinfra.bind`.
 * @typeParam Client - The generated client interface.
 * @param value - The service manifest.
 * @returns A branded generated contract.
 * @throws If the manifest has an invalid shape.
 * @example
 * ```ts
 * const contract = generated<MyClient>({ definitions: {}, operations: [] });
 * ```
 */
export declare function generated<Client>(value: ManifestService): Generated<Client>;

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
export declare const tinfra: Tinfra;

/** Starts a self-contained resource, such as a database or a network. Release it with await using. */
export declare const open: <R extends Resource>(resource: R, options?: import("./scope-object.js").OpenOptions) => Promise<import("./types/index.js").ViewOf<R> & AsyncDisposable>;

/** What a test gets besides its bindings, as its second argument. */
export interface TestContext {
    /** Aborts when the runner stops the test, for example on a timeout. Never does if the runner cannot tell. */
    readonly signal: AbortSignal;
}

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
 * A bound resource that also hands the test a typed client; see `Tinfra.bind` with a `contract`.
 *
 * @typeParam Client - The type of the `client` the test receives next to the outputs.
 */
export interface ClientBinding<Outputs extends Record<string, string>, Client> extends ResourceBinding<Outputs> {
    readonly client: Client;
}

/** Type-level record of a bound value: its type and scope. Appears in the type of a {@link Tinfra}. */
export interface ValueBinding<Value, Kind extends ScopeKind> {
    readonly kind: 'value';
    readonly value: Value;
    readonly scope: Kind;
}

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

/** The values of the requested names `N`, typed per binding. */
export type Selected<B extends Bindings, N extends string, S extends ScopeKind = 'test'> = {
    readonly [K in N & keyof B]: ValueOf<B[K], S>;
};

/**
 * `V` as the list `N` asks for it: required where a name is certainly asked, optional where it may
 * be. A union of lists gives one member per list, where what only the others ask for is absent.
 */
export type Requested<V, N extends readonly string[], All extends string = N[number]> = N extends unknown ? Flat<Partial<Pick<V, N[number] & keyof V>> & Pick<V, Certain<N> & keyof V> & {
    readonly [K in Exclude<All, N[number]>]?: never;
}> : never;

/** The bindings of a project that has bound nothing yet. */
export type NoBindings = {
    readonly [none]: never;
};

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
export interface Tinfra<B extends Bindings = NoBindings> extends Running<B>, TinfraInspection, TinfraTesting<Tinfra<B>>, TinfraDerivation<Tinfra<B>> {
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
     *   it from what the resource declares instead: `contract` (with optional `credentials`), `schema`
     *   for typed reads of a database, `store: true` for a key-value store and
     *   `documents: { database, collections? }` for a document database. At most one of them.
     * - `clients`: more client factories, each under its alias in `clients`. A factory that states an
     *   `endpoint` needs a resource that offers it, `url` when it names none.
     * - `clientScope: 'test'`: every client is built per test.
     * - `isolate: 'test' | 'suite'` gives each test, or each test file, a private copy of a resource
     *   that holds data; its owned dependents start in the same scope. `keep: 'on-failure'` (needs
     *   `isolate`) keeps the copy of a failed test. `fresh` starts a new instance instead.
     * - `startupTimeoutMs`, `expect`, `source` and `openapi`.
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
     *   .bind('api', ({ db }) => service({ ..., env: { DB: ref(db, 'url') } }), { contract });
     * ```
     */
    bind<const Name extends string, R extends Resource>(name: Name & Reserved<R>, definition: R | ((handles: Handles<B>) => R)): Tinfra<B & {
        readonly [K in Name]: BoundResource<R>;
    }>;
    bind<const Name extends string, R extends Resource, const O extends BindOptions>(name: Name & Reserved<R>, definition: R | ((handles: Handles<B>) => R), options: O & Suggested<R> & Admitted<R, O>): Tinfra<B & {
        readonly [K in Name]: Bound<R, O>;
    }>;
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
    with<const V extends Overrides<B>>(overrides: Checked<B, V>, options?: {
        readonly plugins?: readonly Plugin[];
    }): Tinfra<Replaced<B, V>>;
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
    value<const Name extends string, const S extends ScopeKind, const Needs extends readonly (keyof Values<B, S> & string)[] = [], V = unknown>(name: Name, factory: (values: Requested<Values<B, S>, Needs>) => V | Promise<V>, options: ValueOptions<S, Needs, Awaited<V>>): Tinfra<B & {
        readonly [K in Name]: ValueBinding<Awaited<V>, S>;
    }>;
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
    include<const I extends Importer>(importer: I): Tinfra<B & {
        readonly [K in keyof I['resources'] & string]: BoundResource<I['resources'][K]>;
    }>;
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
    include<const P extends string, O extends Bindings>(prefix: P, project: Tinfra<O>): Tinfra<B & {
        readonly [K in keyof O & string as `${P}-${K}`]: O[K];
    }>;
}

/** Options of a value binding. */
export interface ValueOptions<Kind extends ScopeKind, Needs extends readonly string[], Value = unknown> {
    /** When the factory runs and how long its value lives. */
    readonly scope: Kind;
    /**
     * Bindings the factory reads. It receives exactly these, so dependencies are explicit and never
     * inferred from the function. Defaults to none.
     */
    readonly needs?: Needs;
    /**
     * Cleans the value up when its scope closes, even if the test failed. It replaces the value's own
     * `[Symbol.asyncDispose]` / `[Symbol.dispose]`, which is still used when this is omitted.
     */
    readonly dispose?: (value: NoInfer<Value>) => void | Promise<void>;
}

export type SourceBinding = {
    readonly source: ServiceSource;
    readonly openapi?: string;
};

/** Options of a test declared through {@link TinfraTest}: the runner's own, plus the bindings it uses. */
export type TinfraTestOptions<N extends readonly string[], O extends object> = O & {
    /** The bindings the test receives, and what they need. Only these are opened. */
    readonly needs: N;
};

/** `test` of a project: declare tests that use its bindings. `skip` and `only` work as in the runner. */
export interface TinfraTest<B extends Bindings, O extends object> extends TinfraRegister<B, O> {
    readonly skip: TinfraRegister<B, O>;
    readonly only: TinfraRegister<B, O>;
}

/**
 * The base of every error that Tinfra exports, with a stable machine-readable code and an optional
 * original cause. Recognize one with `TinfraError.is`, or with `is` of its class.
 *
 * @remarks Codes of the environment include `resource_failed`, `dependency_cycle`, `timeout`,
 * `unknown_binding`, `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`,
 * `missing_resource`, `missing_schema`, `migration_failed`, `missing_output`,
 * `isolation_unsupported`, `missing_binary`, `expectation_failed`, `invalid_network`,
 * `network_busy`, `scenario_failed`, `fragile`, `neither_order` and `operation_crashed`. Protocol,
 * database and import errors use `http_status`, `http_validation`, `http_parse`, `grpc_status`,
 * `constraint_violation`, `invalid_compose`, `invalid_contract` and `invalid_descriptor`;
 * `SourceError`, `ProjectError` and `ComponentError` have several each.
 */
export declare class TinfraError extends Error {
    readonly code: string;
    /**
     * Whether `value` is an error of this class, also one made by another installed copy of Tinfra.
     * A subclass of your own recognizes only its own errors. Never throws, whatever was thrown.
     * @param value - Anything, usually a caught value.
     */
    static is<T extends TinfraError>(this: {
        readonly prototype: T;
    }, value: unknown): value is T;
    /**
     * Creates an error with its code, message and standard error options.
     * @param code - Stable snake_case identifier.
     * @param message - Human-readable explanation.
     * @param options - Standard error options, including the original cause.
     */
    constructor(code: string, message: string, options?: ErrorOptions);
}

/**
 * A resource failed while the session was running.
 *
 * `cause` is the original error from the provider. `cleanup` holds the failures of releasing what
 * had been acquired, so a failure never hides another. `id` is the key of the failing resource in
 * the environment and `phase` the step that failed: `acquire`, `ready` or `release`.
 */
export declare class ResourceError extends TinfraError {
    readonly id: string;
    readonly phase: 'acquire' | 'ready' | 'release';
    readonly code: 'resource_failed';
    readonly cleanup: ResourceError[];
    constructor(id: string, phase: 'acquire' | 'ready' | 'release', cause: unknown);
}

/** The resources of an environment reference each other in a loop; `message` shows the loop. */
export declare class CycleError extends TinfraError {
    readonly code: 'dependency_cycle';
    constructor(path: readonly string[]);
}

/**
 * Starts an environment, runs `use` while it is ready, and releases everything afterwards.
 *
 * Resources start in dependency order, in parallel inside a level. Whatever happens to `use`
 * (it returns, throws, a resource dies, the signal aborts) a resource is released after everything
 * that depends on it, independent ones in parallel, and all of it within one `cleanupTimeoutMs`.
 *
 * @param environment - Resources by name.
 * @param use - Work to run against the ready environment.
 * @param options - Cancellation, concurrency, capabilities and the release deadline.
 * @returns What `use` returned.
 * @throws `ResourceError` when a resource fails to start, become ready or release (also when its
 * release has not ended at the deadline), or dies while `use` runs. Its `cause` is the provider's
 * error, verbatim: providers must not put secrets in it.
 * @throws `CycleError` when the environment has a dependency loop.
 * @throws `RangeError` when `concurrency` or `cleanupTimeoutMs` is not a positive integer in range.
 * @example
 * ```ts
 * const url = await withSession({ db: postgres() }, async (s) => s.outputs.db?.url, {
 *   capabilities: { containers: docker() },
 * });
 * ```
 */
export declare function withSession<T>(environment: Environment, use: (session: Session) => Promise<T>, options?: SessionOptions): Promise<T>;

/** How long a private copy of a resource lives: for one test, or for every test of one file. */
export type IsolationScope = 'suite' | 'test';

/** What a resource can wait for without reading its outputs; see {@link Resource.dependsOn}. */
export type Dependency = Handle | Resource;

/** Something an environment needs, described: an immutable value, not a running thing. */
export interface Resource<Outputs extends Record<string, string> = Record<string, string>, Config = unknown, View = unknown> extends DatabasePreparation {
    readonly kind: string;
    /** A declared `View`, an object, needs a provider marked `local`, whose leases carry it. */
    readonly provider: Provider<Config, Outputs, View> & ([View] extends [object] ? {
        readonly local: true;
    } : unknown);
    readonly config: Config;
    /** Values handed to the provider; a {@link Ref} (alone or inside a {@link Template}) makes this resource depend on another one. */
    readonly inputs: Readonly<Record<string, Input>>;
    /** The protocol spoken at the outputs that have a known one; client factories select by it. */
    readonly endpoints?: Readonly<Record<string, {
        readonly protocol: string;
    }>>;
    /**
     * Resources that must be ready before this one starts, even though it reads none of their
     * outputs: a {@link Handle} points at whatever is bound under a name, a resource at that object.
     */
    readonly dependsOn?: readonly Dependency[];
    /** A local generator capability; planning it must not acquire this resource. */
    readonly generator?: GeneratorCapability;
    /** Bounds acquisition, readiness and preparation, and each private copy (else 60 000 ms). */
    readonly startupTimeoutMs?: number;
    /** The host executables it needs that are missing; checked before any resource of a session starts. */
    readonly missing?: () => readonly Requirement[];
    /** Present on resources that hold structured data; read by `Tinfra.introspect`. */
    readonly schema?: SchemaSource;
    /** Present on resources that hold keys; read by `Tinfra.bind` with `store`. */
    readonly store?: KeyValueSource;
    /** Present on resources that hold documents; read by `Tinfra.bind` with `documents`. */
    readonly documents?: DocumentSource;
    /** Present on resources that can give each test or file a private copy of themselves. */
    readonly isolation?: Isolation;
    /** Set by `bind(..., { isolate })`: the scope that gets its own copy. */
    readonly isolate?: IsolationScope;
    /** Set by `bind(..., { fresh })`: the scope that starts its own new instance of the resource. */
    readonly fresh?: IsolationScope;
    /** Set by `bind(..., { keep })`: keep the copy of a scope that failed instead of removing it. */
    readonly keep?: 'on-failure';
    /** Set by `bind(..., { expect })`: a check, after the tests, that the resource was used. */
    readonly expect?: {
        readonly used: (outputs: Readonly<Record<string, string>>) => boolean | Promise<boolean>;
        readonly reason?: string;
        /** How long `used` may take, in milliseconds. Defaults to 30 000. */
        readonly timeoutMs?: number;
    };
}

/** A dependency on an output of another resource; created with {@link ref}. */
export type Ref<K extends string = string> = ResourceRef<K> | BindingRef<K>;

/**
 * A string made of literal text and {@link Ref}s, created with {@link template}. It resolves to
 * the concatenation once every referenced resource is ready.
 */
export interface Template {
    readonly type: 'tinfra.template';
    readonly parts: readonly (string | Ref)[];
}

/** What an input or `env` value can be: a literal, a reference or a template. */
export type Input = string | Ref | Template;

/**
 * Makes a resource depend on an output of another one.
 *
 * Pass the resource itself to point at that exact object, or a {@link handle} to point at whatever
 * is bound under that name when the environment is planned.
 *
 * @param target - The resource, or a handle to it.
 * @param output - An output name the resource declares; a misspelled name does not compile.
 * @returns A reference to use as an input (`env` value) of another resource. Its value is
 * resolved only after the target is ready, and the target is started first.
 * @example
 * ```ts
 * const db = postgres();
 * const api = service({ command: ['./api'], env: { DATABASE_URL: ref(db, 'url') }, ready: { type: 'http', path: '/' } });
 * ```
 */
export declare function ref<O extends Record<string, string>, C, K extends keyof NoInfer<O> & string>(target: Resource<O, C> | Handle<O>, output: K): Ref<K>;

/**
 * Builds a string that embeds references, for values that are more than one output
 * (`redis://:${password}@${host}`). Interpolate {@link ref}s or plain strings.
 *
 * @returns A {@link Template} to use as an `env` value; every referenced resource starts first.
 * @example
 * ```ts
 * service({ command: ['./api'], env: { REDIS_URL: template`redis://${ref(cache, 'host')}:${ref(cache, 'port')}` }, ready: { type: 'started' } });
 * ```
 */
export declare function template(strings: TemplateStringsArray, ...values: readonly (string | Ref)[]): Template;
````

## Referenced, not exported

````text
export declare class HttpStatusError extends TinfraError {
    readonly code: 'http_status';
    readonly response: Response;
    readonly data: unknown;
    constructor(response: Response, data?: unknown);
}

export interface HttpClientOptions<TContract extends HttpContract = HttpContract> {
    readonly baseUrl: string;
    readonly contract?: TContract;
    readonly fetch?: typeof globalThis.fetch;
    readonly credentials?: HttpCredentials;
}

/** What the client sends to authenticate every request. */
export type HttpCredentials = {
    readonly type: 'bearer';
    readonly token: string;
} | {
    readonly type: 'api-key';
    readonly name: string;
    readonly value: string;
    readonly in: 'header';
};

export interface HttpRequestOptions {
    readonly signal?: AbortSignal;
    readonly validateRequest?: boolean;
}

type ParamsInput<TOperation> = TOperation extends {
    readonly params: infer TSchema extends StandardSchemaV1;
} ? StandardSchemaV1.InferInput<TSchema> : never;

export type OperationOutput<TOperation> = TOperation extends {
    readonly responses: infer TResponses;
} ? {
    [TStatus in keyof TResponses]: StatusNumber<TStatus> extends infer N extends number ? `${N}` extends `2${string}` ? SchemaOutput<TResponses[TStatus]> : never : never;
}[keyof TResponses] : TOperation extends {
    readonly response: infer TSchema extends StandardSchemaV1;
} ? StandardSchemaV1.InferOutput<TSchema> : never;

type LocationInput<TInput> = {
    readonly [K in keyof TInput as TInput[K] extends StandardSchemaV1 ? undefined extends StandardSchemaV1.InferInput<TInput[K]> ? never : K : never]: TInput[K] extends StandardSchemaV1 ? StandardSchemaV1.InferInput<TInput[K]> : never;
} & {
    readonly [K in keyof TInput as TInput[K] extends StandardSchemaV1 ? undefined extends StandardSchemaV1.InferInput<TInput[K]> ? K : never : never]?: TInput[K] extends StandardSchemaV1 ? StandardSchemaV1.InferInput<TInput[K]> : never;
};

export type OperationArguments<TOperation> = HttpContract[string] extends TOperation ? [input: never] : [TOperation] extends [{
    readonly params: StandardSchemaV1;
}] ? [input: ParamsInput<TOperation>, options?: HttpRequestOptions] : TOperation extends {
    readonly input: infer TInput;
} ? {
    [K in keyof TInput]-?: {} extends Pick<TInput, K> ? K : never;
}[keyof TInput] extends never ? {} extends LocationInput<TInput> ? [input?: LocationInput<TInput>, options?: HttpRequestOptions] : [input: LocationInput<TInput>, options?: HttpRequestOptions] : [input: never] : 'params' extends keyof TOperation ? [TOperation] extends [{
    readonly params?: never;
}] ? [options?: HttpRequestOptions] : [input: never] : [options?: HttpRequestOptions];

type SchemaOutput<TSchema> = TSchema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<TSchema> : undefined;

type StatusNumber<TStatus> = TStatus extends number ? TStatus : TStatus extends `${infer N extends number}` ? N : never;

type HttpResponseEvidence = {
    /** Declared response bodies are consumed; use body to inspect their captured text. */
    readonly response: Response;
    /** Undefined when no body was read, including a failed or oversized read. */
    readonly body: string | undefined;
};

type StatusResult<TStatus, TSchema> = StatusNumber<TStatus> extends infer N extends number ? `${N}` extends `2${string}` ? {
    readonly ok: true;
    readonly status: N;
    readonly data: SchemaOutput<TSchema>;
} & HttpResponseEvidence : {
    readonly ok: false;
    readonly status: N;
    readonly data: SchemaOutput<TSchema>;
} & HttpResponseEvidence : never;

export type HttpOperationResult<TOperation> = TOperation extends {
    readonly responses: infer TResponses;
} ? {
    [TStatus in keyof TResponses]: StatusResult<TStatus, TResponses[TStatus]>;
}[keyof TResponses] : ({
    readonly ok: true;
    readonly status: number;
    readonly data: OperationOutput<TOperation>;
} | {
    readonly ok: false;
    readonly status: number;
    readonly data: undefined;
}) & HttpResponseEvidence;

export interface HttpClient<TContract extends HttpContract = HttpContract> {
    readonly get: (path: string, options?: HttpRequestOptions) => Promise<Response>;
    readonly call: <TKey extends keyof TContract & string>(name: TKey, ...args: OperationArguments<TContract[TKey]>) => Promise<OperationOutput<TContract[TKey]>>;
    readonly result: <TKey extends keyof TContract & string>(name: TKey, ...args: OperationArguments<TContract[TKey]>) => Promise<HttpOperationResult<TContract[TKey]>>;
    readonly raw: {
        <TKey extends keyof TContract & string>(name: TKey, ...args: OperationArguments<TContract[TKey]>): Promise<HttpRawResult>;
        <TKey extends keyof TContract & string>(name: TContract[TKey] extends {
            readonly input: HttpInput;
        } ? TKey : never, input: {
            path?: unknown;
            query?: unknown;
            headers?: unknown;
            body?: unknown;
        }, options: HttpRequestOptions & {
            readonly validateRequest: false;
        }): Promise<HttpRawResult>;
    };
}

export declare class HttpResponseParseError extends TinfraError {
    readonly code: 'http_parse';
    readonly response: Response;
    constructor(response: Response, cause: unknown);
}

export declare class HttpValidationError extends TinfraError {
    readonly code: 'http_validation';
    readonly phase: 'request' | 'response';
    readonly issues: readonly StandardSchemaV1.Issue[];
    constructor(phase: 'request' | 'response', issues: readonly StandardSchemaV1.Issue[]);
}

/**
 * How an element is found. Prefer them in this order: role and accessible name, label, test
 * identifier, text. Raw CSS and positional selectors are deliberately not part of the port.
 */
export type Locator = {
    readonly by: 'role';
    readonly role: string;
    readonly name?: string;
    readonly exact?: boolean;
} | {
    readonly by: 'label';
    readonly label: string;
} | {
    readonly by: 'testId';
    readonly id: string;
} | {
    readonly by: 'text';
    readonly text: string;
};

/** Bounds how long an action waits for its element. */
export interface ElementOptions {
    readonly timeoutMs?: number;
}

/** One element, found when an action runs, not when the locator is made. */
export interface WebElement {
    click(options?: ElementOptions): Promise<void>;
    fill(value: string, options?: ElementOptions): Promise<void>;
    text(options?: ElementOptions): Promise<string>;
    /** Resolves when the element is on the page. */
    waitFor(options?: ElementOptions): Promise<void>;
}

/** Bounded raw facts from one page. URLs and names may contain sensitive data. */
export interface WebPageFacts {
    /** Conservatively identified roles and names; unsupported semantics are omitted. */
    readonly elements: readonly {
        readonly role: string;
        readonly name: string;
    }[];
    /** Test identifiers with their associated semantic fact, when one was available. */
    readonly testIds?: readonly {
        readonly id: string;
        readonly role?: string;
        readonly name?: string;
    }[];
    /** At least one observed candidate matched multiple elements in the executable locator scope. */
    readonly ambiguous?: boolean;
    /** Anchor destinations as resolved by the browser, including any query or fragment. */
    readonly links: readonly string[];
    /** Whether more supported elements were observed than the requested bound. */
    readonly elementsTruncated: boolean;
    /** Whether more anchor destinations were observed than the requested bound. */
    readonly linksTruncated: boolean;
}

/** Positive safe-integer per-page enumeration limits. */
export interface WebPageFactLimits {
    /** Maximum semantic elements returned. */
    readonly elements: number;
    /** Maximum anchor destinations returned. */
    readonly links: number;
}

/** One page of a context. */
export interface WebPage<Native = unknown> {
    /** The driver's own page object, for what the port does not offer. */
    readonly native: Native;
    /** @param url - Absolute. */
    goto(url: string, options?: {
        readonly signal?: AbortSignal;
    }): Promise<void>;
    locate(locator: Locator): WebElement;
    /**
     * Enumerates a conservative semantic subset and anchor links without interacting with controls.
     *
     * @param limits - Positive per-page bounds.
     * @param options - An optional signal that interrupts enumeration.
     * @returns Raw facts and truncation flags, not a complete accessibility tree.
     * @throws If limits are invalid, enumeration fails, or the signal is aborted.
     */
    enumerate(limits: WebPageFactLimits, options?: {
        readonly signal?: AbortSignal;
    }): Promise<WebPageFacts>;
    url(): string;
}

/** Whether the driver can collect each body direction within a strict bound. */
export interface BodyCapabilities {
    readonly request: boolean;
    readonly response: boolean;
}

/** Body collection requested for a context; omitted means no bodies are collected. */
export interface WebContextOptions {
    readonly bodies?: {
        readonly maxBytes: number;
    };
}

/**
 * An isolated browser session: cookies, storage and observed events belong to it alone.
 *
 * Closing it closes its pages and ends `events`, after delivering what was already observed.
 */
export interface WebContext<Native = unknown> extends AsyncDisposable {
    /** Events from the moment the context exists, even if nobody iterates yet. */
    readonly events: AsyncIterable<RawWebEvent>;
    newPage(): Promise<WebPage<Native>>;
    /** Idempotent. */
    close(): Promise<void>;
}

export interface WebBrowser<Native = unknown> extends AsyncDisposable {
    readonly bodyCapabilities: BodyCapabilities;
    newContext(options?: WebContextOptions): Promise<WebContext<Native>>;
    /** Idempotent; also closes every context left open. */
    close(): Promise<void>;
}

/** What a driver may be asked to launch; it rejects what it does not support. */
export interface LaunchOptions {
    readonly browser?: 'chromium' | 'firefox' | 'webkit';
    readonly headless?: boolean;
}

/** A browser technology, as a value: Tinfra never imports one. */
export interface WebDriver<Native = unknown> {
    readonly name: string;
    readonly bodyCapabilities: BodyCapabilities;
    /**
     * Starts a browser.
     *
     * @throws When `signal` aborts, with nothing left running.
     */
    launch(options: LaunchOptions, context: {
        readonly signal: AbortSignal;
    }): Promise<WebBrowser<Native>>;
}

/** Header names and values as the browser reported them. */
export type Headers = Readonly<Record<string, string>>;

/** What kind of request the browser made. */
export type ResourceKind = 'fetch' | 'xhr' | 'document' | 'other';

/** A request, as a driver reports it. */
export interface RawRequest {
    readonly kind: 'request';
    /** Unique per request within a context; the response and failure of the request carry it too. */
    readonly id: string;
    readonly method: string;
    readonly url: string;
    readonly resource: ResourceKind;
    readonly headers: Headers;
    /** False when closure may have prevented complete headers; absent means complete. */
    readonly headersComplete?: false;
    readonly body?: Uint8Array;
}

/** A response, as a driver reports it. */
export interface RawResponse {
    readonly kind: 'response';
    readonly id: string;
    readonly method: string;
    readonly url: string;
    readonly status: number;
    readonly headers: Headers;
    /** False when closure may have prevented complete headers; absent means complete. */
    readonly headersComplete?: false;
    readonly body?: Uint8Array;
}

/** A request that failed before any response, as a driver reports it. */
export interface RawFailure {
    readonly kind: 'failed';
    readonly id: string;
    readonly method: string;
    readonly url: string;
    readonly error: string;
}

/** An error thrown inside the page, as a driver reports it. */
export interface RawPageError {
    readonly kind: 'pageerror';
    readonly message: string;
}

/** What a driver emits on a context: no sequence number, no redaction, no evidence label yet. */
export type RawWebEvent = RawRequest | RawResponse | RawFailure | RawPageError;

type Elements<Model, Page extends keyof Model> = Model[Page] extends {
    readonly elements: infer E;
} ? keyof E & string : never;

export interface WebClientPage<Element extends string> {
    fill(element: Element, value: string): Promise<void>;
    click(element: Element): Promise<void>;
    text(element: Element): Promise<string>;
}

export interface WebClient<Model> extends AsyncDisposable {
    open<Page extends keyof Model & string>(page: Page): Promise<WebClientPage<Elements<Model, Page>>>;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface HttpInput {
    readonly path?: StandardSchemaV1;
    readonly query?: StandardSchemaV1;
    readonly headers?: StandardSchemaV1;
    readonly body?: StandardSchemaV1;
}

export type HttpOperation = {
    readonly method: HttpMethod;
    readonly path: string;
} & ({
    readonly response: StandardSchemaV1;
    readonly responses?: Readonly<Record<number, StandardSchemaV1 | undefined>>;
} | {
    readonly response?: StandardSchemaV1 | undefined;
    readonly responses: Readonly<Record<number, StandardSchemaV1 | undefined>>;
}) & ({
    readonly params?: StandardSchemaV1;
    readonly input?: never;
} | {
    readonly input: HttpInput;
    readonly params?: never;
});

export type HttpContract = Readonly<Record<string, HttpOperation>>;

/** A document as a store holds it; an `_id` that the store generated is given back as a string. */
export type Document = Readonly<Record<string, unknown>>;

/** The values a filter can compare with equality. */
export type FilterValue = string | number | boolean | null;

/** Equality on top-level fields; every field must match. */
export type DocumentFilter = Readonly<Record<string, FilterValue>>;

/** The options of a write. */
export interface SetOptions {
    /** The key expires after this many milliseconds; a whole number of at least 1. */
    readonly ttlMs?: number;
}

type Delivery<M> = {
    /** The channel it was published to. */
    readonly channel: string;
    /** What was published, or what the `json` schema of the subscription made of it. */
    readonly message: M;
};

/** One message received on a channel. */
export type ChannelMessage<M = string> = Delivery<M>;

/**
 * Messages from the channels of a subscription. `receive` and one `for await` take them from the
 * same queue, in the order they arrived, one reader at a time; disposing it ends both and releases
 * its connection.
 */
export interface Subscription<M = string> extends AsyncIterable<Delivery<M>>, AsyncDisposable {
    /**
     * The next message.
     *
     * @param options - `timeoutMs` bounds the wait for a message to arrive (not its validation);
     * `signal` cancels this read. A read that is cancelled or times out takes nothing.
     * @returns The oldest message nobody has taken yet.
     * @throws The reason of `signal`, or an error with code `timeout`, `subscription_busy`,
     * `subscription_closed`, `subscription_overflow`, `subscription_disconnected` or
     * `message_invalid`; the last three end the subscription.
     */
    receive(options: {
        readonly timeoutMs: number;
        readonly signal?: AbortSignal;
    }): Promise<Delivery<M>>;
}

/** One open connection to a key-value store; disposing it closes the connection. */
export interface KeyValueConnection extends AsyncDisposable {
    /** The value of a key, or `undefined` when there is none. */
    get(key: string): Promise<string | undefined>;
    /** Stores a value, replacing any previous one and its lifetime. */
    set(key: string, value: string, options: SetOptions): Promise<void>;
    /** Removes a key; `true` when it existed. */
    delete(key: string): Promise<boolean>;
    /** Whether a key exists. */
    exists(key: string): Promise<boolean>;
    /** The keys that match a glob pattern (`*` and `?`): every one, or the first `limit` when given. */
    scan(pattern: string, limit?: number): Promise<readonly string[]>;
    /** The milliseconds left of a key; `-1` when it exists without a lifetime and `-2` when it does not exist. */
    ttl(key: string): Promise<number>;
    /**
     * Makes the commands of this connection act on numbered logical database `database`. Absent when
     * the store has no numbered databases.
     *
     * @throws If the store refuses the number; the message never includes the URL or credentials.
     */
    select?(database: number): Promise<void>;
    /** Publishes a message; resolves with how many subscribers received it. Absent when the store has no publish/subscribe. */
    publish?(channel: string, message: string): Promise<number>;
    /** The active channels that match a glob pattern. Absent when the store has no publish/subscribe. */
    channels?(pattern: string): Promise<readonly string[]>;
    /**
     * Subscribes to channels or glob patterns on a connection of its own and calls `onMessage` for
     * each message; resolves once the store confirms, so a message published next is delivered. It
     * calls `onFailure` if that connection is lost, and never subscribes again on its own. Absent
     * when the store has no publish/subscribe.
     *
     * @returns `close` releases the subscriber; it is called once.
     */
    subscribe?(channels: readonly string[], onMessage: (message: ChannelMessage) => void, onFailure: (error: Error) => void): Promise<{
        readonly close: () => Promise<void>;
    }>;
}

/**
 * Typed access to the keys of a key-value store, for assertions and fixtures. It offers no command
 * outside this list, no schema and no pipeline.
 *
 * @typeParam C - The connection of the driver: `database` is offered only when it has `select`, and
 * `publish`, `channels` and `subscribe` only when it has all three. Every command when omitted.
 *
 * @remarks Disposing it (`await using`, or the scope that built it) closes its connection. Only
 * resources that Tinfra itself starts offer one, so a borrowed store is never written.
 */
export type KeyValueClient<C extends KeyValueConnection = Required<KeyValueConnection>> = AsyncDisposable & {
    /**
     * The value of a key.
     *
     * @param key - A non-empty string.
     * @returns The value, or `undefined` when there is none.
     */
    get(key: string): Promise<string | undefined>;
    /**
     * Stores a value, replacing any previous one and its lifetime.
     *
     * @param key - A non-empty string.
     * @param value - A string.
     * @param options - `ttlMs` makes the key expire; a whole number of at least 1.
     */
    set(key: string, value: string, options?: {
        readonly ttlMs?: number;
    }): Promise<void>;
    /**
     * Removes a key.
     *
     * @param key - A non-empty string.
     * @returns `true` when the key existed.
     */
    delete(key: string): Promise<boolean>;
    /**
     * Whether a key exists.
     *
     * @param key - A non-empty string.
     */
    exists(key: string): Promise<boolean>;
    /**
     * How many keys match a glob pattern.
     *
     * @param pattern - `*` and `?` wildcards; every key when omitted.
     */
    count(pattern?: string): Promise<number>;
    /**
     * The keys that match a glob pattern (in the store's own order). A result that would be cut at
     * `limit` is an error unless `partial` says a cut is fine.
     *
     * @param pattern - `*` and `?` wildcards; every key when omitted.
     * @param options - `limit` is how many keys may be returned; a whole number of at least 1, 1000
     * by default. `partial: true` returns the first `limit` keys when more match, instead of failing.
     * @returns Every matching key, or with `partial: true` at most `limit` of them.
     * @throws An error with code `keys_truncated` when more than `limit` keys match and
     * `partial` is not `true`; use a narrower pattern, a higher `limit` or `partial: true`.
     */
    keys(pattern?: string, options?: {
        readonly limit?: number;
        readonly partial?: boolean;
    }): Promise<readonly string[]>;
    /**
     * The time left before a key expires.
     *
     * @param key - A non-empty string.
     * @returns The milliseconds left; `null` when the key exists and never expires; `undefined` when the key does not exist.
     */
    ttl(key: string): Promise<number | null | undefined>;
} & (C extends Required<Pick<KeyValueConnection, 'select'>> ? {
    /**
     * A client for one of the numbered logical databases of the same store, such as Redis
     * `SELECT`. The commands of the returned client act on that database; this client keeps its own.
     *
     * @param database - A whole number of at least 0; the store decides which ones exist.
     * @returns A client on that database. Calls with the same number share one connection while
     * any of them is open; disposing one releases only that caller, and the connection closes when
     * the last one is disposed (the next call opens a new one). Disposing this client closes them
     * all, so one `await using` covers every database client it made.
     * @throws If the number is invalid or the store refuses it.
     */
    database(database: number): Promise<KeyValueClient<C>>;
} : unknown) & (C extends Required<Pick<KeyValueConnection, 'publish' | 'channels' | 'subscribe'>> ? {
    /**
     * Publishes a message to a channel.
     *
     * @param channel - A non-empty string.
     * @param message - A string.
     * @returns How many subscribers received it; 0 when nobody listens (the message is not kept).
     */
    publish(channel: string, message: string): Promise<number>;
    /**
     * The channels somebody is subscribed to that match a glob pattern. Subscribing to a pattern
     * does not create a channel in this list.
     *
     * @param pattern - `*` and `?` wildcards; every channel when omitted.
     */
    channels(pattern?: string): Promise<readonly string[]>;
    /**
     * Receives the messages of channels or glob patterns. It resolves once the store confirms the
     * subscription, so what is published next is delivered; delivery is at most once, and a
     * message that matches a channel and a pattern arrives once for each.
     *
     * @param channels - Channel names or patterns (`*`, `?`, `[...]`); at least one.
     * @returns The messages, read with `receive` or one `for await`. `await using` (or disposing
     * the client) ends it.
     * @throws If a reader falls 10 000 messages behind or the connection is lost, the reads fail.
     */
    subscribe(channels: readonly string[]): Promise<Subscription>;
    /**
     * Like `subscribe(channels)`, reading every message as JSON.
     *
     * @param options - `json` is a Standard Schema: each message is parsed and validated as it is
     * read, and one that fails ends the subscription with code `message_invalid`.
     */
    subscribe<S extends StandardSchemaV1>(channels: readonly string[], options: {
        readonly json: S;
    }): Promise<Subscription<StandardSchemaV1.InferOutput<S>>>;
} : unknown);

/**
 * How a resource that holds keys offers its {@link KeyValueClient}.
 *
 * @typeParam C - The connection of its driver, which decides what the client offers.
 */
export interface KeyValueSource<C extends KeyValueConnection = KeyValueConnection> {
    /**
     * Opens access to the running resource; see `Tinfra.bind` with `store`.
     *
     * @param outputs - The outputs of the acquired resource, such as `url`.
     * @param options - `signal` is the owner's: aborting it closes the client and everything it opened.
     * @returns The client; the scope that holds it disposes it.
     */
    client(outputs: Readonly<Record<string, string>>, options?: {
        readonly signal?: AbortSignal;
    }): Promise<KeyValueClient<C>>;
}

/** What a resource declares about preparing its database before anything depends on it. */
export interface DatabasePreparation {
    /**
     * A command that brings the database to its current schema, run on the host, with no shell, once
     * on each new database that Tinfra owns. With `history: 'migrator'` the command may also run on
     * data that can outlive the resource: it owns the history, the locking and the safe replay of what
     * it applies. Tinfra does not check that it does.
     */
    readonly migrate?: readonly string[] | {
        readonly command: readonly string[];
        readonly history: 'migrator';
    };
    /**
     * What the author of the resource guarantees about its data: `'new'`, a new disposable database
     * on every acquisition; `'retained'`, data that can outlive it. Without it the data is uncertain.
     */
    readonly data?: 'new' | 'retained';
}

/**
 * Typed access to the rows of a database, generated from its schema. For assertions on persisted
 * state and for inserting fixtures; there is no update or delete.
 *
 * @typeParam S - The generated `schema`, so table names, keys, filters and rows are checked.
 * @remarks Disposing it (`await using`, or the scope that built it) closes its connection.
 */
export interface RelationalClient<S extends DatabaseSchema> extends AsyncDisposable {
    /**
     * One row by primary key.
     *
     * @param table - A table of the schema; it needs a primary key.
     * @param key - The key value, or an object of the key columns when the key has several.
     * @returns The row, or `undefined` when none has that key.
     * @throws If the table has no primary key, or the row does not match the schema (stale `schema.ts`).
     */
    get<const T extends keyof S & string>(table: T, key: Key<S[T]>): Promise<Row<S[T]> | undefined>;
    /**
     * The rows whose columns equal the filter, ordered by primary key.
     *
     * @param table - A table of the schema.
     * @param where - Equality filter; every row when omitted.
     * @returns The rows.
     * @throws If a row does not match the schema (stale `schema.ts`).
     */
    find<const T extends keyof S & string>(table: T, where?: Where<S[T]>): Promise<readonly Row<S[T]>[]>;
    /**
     * How many rows equal the filter.
     *
     * @param table - A table of the schema.
     * @param where - Equality filter; every row when omitted.
     * @returns The count.
     */
    count<const T extends keyof S & string>(table: T, where?: Where<S[T]>): Promise<number>;
    /**
     * Inserts one row and returns it as stored, with the values the database generated.
     *
     * @param table - A table of the schema.
     * @param values - The columns to set; the database fills defaults and identities for the rest.
     * @returns The stored row.
     * @throws If a column is unknown or always generated, or the database rejects the row (constraint).
     * @remarks Only resources that Tinfra itself starts offer a client, so fixtures are never written to
     * a borrowed database.
     */
    insert<const T extends keyof S & string>(table: T, values: Insert<S[T]>): Promise<Row<S[T]>>;
}

/**
 * How a resource tells its schema, for `Tinfra.introspect`. Only resources that hold structured data
 * (databases) offer it.
 */
export interface SchemaSource {
    /**
     * Reads the schema of the running resource.
     *
     * @param outputs - The outputs of the acquired resource, such as `url`.
     * @param options - `signal` aborts when the run is cancelled.
     * @returns The tables with their columns and primary keys.
     */
    introspect(outputs: Readonly<Record<string, string>>, options: {
        readonly signal: AbortSignal;
    }): Promise<DatabaseSchema>;
    /**
     * Opens read access to the running resource, typed by its generated schema; see `Tinfra.bind` with `schema`.
     *
     * @param outputs - The outputs of the acquired resource, such as `url`.
     * @param schema - The generated `schema`, which names the tables, columns and keys to read.
     * @returns The client; the scope that holds it disposes it.
     */
    client?<S extends DatabaseSchema>(outputs: Readonly<Record<string, string>>, schema: S): Promise<RelationalClient<S>>;
}

/** Standard Schemas by collection name, to type and validate what a document client reads and inserts. */
export type DocumentSchemas = Readonly<Record<string, StandardSchemaV1>>;

/** No collection has a schema: the default of {@link DocumentClient}. */
export type NoSchemas = Readonly<Record<string, never>>;

type Output<C extends DocumentSchemas, K extends string> = K extends keyof C ? [C[K]] extends [never] ? Document : StandardSchemaV1.InferOutput<C[K]> : Document;

type Input<C extends DocumentSchemas, K extends string> = K extends keyof C ? [C[K]] extends [never] ? Document : StandardSchemaV1.InferInput<C[K]> : Document;

/**
 * Typed access to the collections of a document database, for assertions and fixtures. It offers
 * no update, delete, aggregation or operator: a filter is equality on top-level fields.
 *
 * @typeParam C - The Standard Schemas given by collection; their collections are typed and validated, the others are plain {@link Document}s.
 * @remarks Disposing it (`await using`, or the scope that built it) closes its connection. Only
 * resources that Tinfra itself starts offer one, so fixtures are never written to a borrowed database.
 */
export interface DocumentClient<C extends DocumentSchemas = NoSchemas> extends AsyncDisposable {
    /**
     * The first document that matches, by `_id` order.
     *
     * @param collection - A non-empty name without `$` or NUL, not starting with `system.`.
     * @param filter - Equality on top-level fields (string, number, boolean or null).
     * @returns The document, or `undefined` when none matches.
     * @throws If the collection or filter is invalid, or a stored document does not match its schema.
     */
    get<const K extends string>(collection: K, filter: DocumentFilter): Promise<Output<C, K> | undefined>;
    /**
     * The documents that match, ordered by `_id`.
     *
     * @param collection - A collection name.
     * @param filter - Equality on top-level fields; every document when omitted.
     * @throws If the collection or filter is invalid, or a stored document does not match its schema.
     */
    find<const K extends string>(collection: K, filter?: DocumentFilter): Promise<readonly Output<C, K>[]>;
    /**
     * How many documents match.
     *
     * @param collection - A collection name.
     * @param filter - Equality on top-level fields; every document when omitted.
     */
    count(collection: string, filter?: DocumentFilter): Promise<number>;
    /**
     * Stores one document, creating the collection when it is new.
     *
     * @param collection - A collection name.
     * @param document - An object whose fields do not start with `$`; checked against the collection's schema if it has one.
     * @returns The document as stored, with the `_id` the database generated (as a string) when none was given.
     * @throws If the document does not match its schema or the database rejects it.
     */
    insert<const K extends string>(collection: K, document: Input<C, K>): Promise<Output<C, K>>;
}

/** How a resource that holds documents offers its {@link DocumentClient}. */
export interface DocumentSource {
    /**
     * Opens access to the running resource; see `Tinfra.bind` with `documents`.
     *
     * @param outputs - The outputs of the acquired resource, such as `url`.
     * @param options - The `database` to use and a Standard Schema per collection.
     * @returns The client; the scope that holds it disposes it.
     */
    client<C extends DocumentSchemas>(outputs: Readonly<Record<string, string>>, options: {
        readonly database: string;
        readonly collections?: C;
    }): Promise<DocumentClient<C>>;
}

/** The kinds of value a column holds in TypeScript, whatever its database type is. */
export type ColumnType = 'string' | 'number' | 'boolean' | 'json' | 'date' | 'bytes';

/** One column of a table. */
export interface ColumnSchema {
    readonly type: ColumnType;
    /** Whether the column accepts `NULL`, so its value is `T | null`. */
    readonly nullable: boolean;
    /** The database fills the column when an insert omits it (default, serial, identity). */
    readonly default?: boolean;
    /** The database always computes the column (generated expression, `GENERATED ALWAYS` identity): inserts cannot set it. */
    readonly generated?: boolean;
}

/** One table: its columns by name and the columns of its primary key, in key order. */
export interface TableSchema {
    readonly columns: Readonly<Record<string, ColumnSchema>>;
    readonly primaryKey: readonly string[];
}

/** The tables of a database by name; what introspection reads and generation writes. */
export type DatabaseSchema = Readonly<Record<string, TableSchema>>;

type ValueOf<C extends ColumnSchema> = {
    string: string;
    number: number;
    boolean: boolean;
    json: unknown;
    date: Date;
    bytes: Uint8Array;
}[C['type']];

/**
 * The row type of a table: one property per column, `null` where the column is nullable.
 *
 * @typeParam T - A table of a {@link DatabaseSchema}, usually `typeof schema.users` of a generated file.
 */
export type Row<T extends TableSchema> = {
    readonly [K in keyof T['columns']]: T['columns'][K]['nullable'] extends true ? ValueOf<T['columns'][K]> | null : ValueOf<T['columns'][K]>;
};

type InsertMode<C extends ColumnSchema> = C extends {
    readonly generated: true;
} ? 'never' : C extends {
    readonly default: true;
} | {
    readonly nullable: true;
} ? 'optional' : 'required';

/**
 * The values of an insert: columns that need one are required; nullable columns and columns with a
 * database default may be omitted; columns the database always generates are not accepted.
 */
export type Insert<T extends TableSchema> = {
    readonly [K in keyof T['columns'] as InsertMode<T['columns'][K]> extends 'required' ? K : never]: Row<T>[K];
} & {
    readonly [K in keyof T['columns'] as InsertMode<T['columns'][K]> extends 'optional' ? K : never]?: Row<T>[K];
};

type Comparable = 'string' | 'number' | 'boolean' | 'date';

/**
 * Equality filter of a table: columns and the value each must have (`null` matches `NULL`).
 * `json` and `bytes` columns cannot be compared and are not offered.
 */
export type Where<T extends TableSchema> = {
    readonly [K in keyof T['columns'] as T['columns'][K]['type'] extends Comparable ? K : never]?: Row<T>[K & keyof Row<T>];
};

/** The primary key of a table: the value of a single-column key, or an object of its columns. */
export type Key<T extends TableSchema> = T['primaryKey'] extends readonly [infer K] ? K extends keyof Row<T> ? Row<T>[K] : never : Pick<Row<T>, T['primaryKey'][number] & keyof Row<T>>;

/** What a binding can add next to the outputs of its resource. */
export interface ClientOptions {
    readonly contract?: HttpContract | Generated<unknown>;
    /** Authenticates every request of the `contract` client; needs a `contract`. */
    readonly credentials?: HttpCredentials;
    readonly schema?: DatabaseSchema;
    readonly store?: true;
    readonly documents?: DocumentOptions;
    readonly client?: ClientFactory<unknown>;
    /** More clients, each under its alias in the test's `clients`; the primary stays `client`. */
    readonly clients?: Readonly<Record<string, ClientFactory<unknown>>>;
    /** Makes `client` and `clients` per test instead of once for whoever shares the resource. */
    readonly clientScope?: 'test';
}

export type ClientFactory<Client> = (outputs: Readonly<Record<string, string>>, context: {
    readonly signal: AbortSignal;
    readonly outputRoot: string;
    readonly outputProject?: string;
}) => Promise<Client>;

/** What a binding asks for with `documents`: the database, and optionally a schema per collection. */
export interface DocumentOptions {
    readonly database: string;
    readonly collections?: DocumentSchemas;
}

/** The bindings whose client comes from the resource itself: a key-value store or a document database. */
export type KeyedClient = {
    readonly store: true;
} | {
    readonly documents: DocumentOptions;
};

/** The client such options ask for: collections without a schema are plain documents. */
export type KeyedClientOf<O> = O extends {
    readonly store: true;
} ? KeyValueClient : O extends {
    readonly documents: {
        readonly collections: infer C extends DocumentSchemas;
    };
} ? DocumentClient<C> : DocumentClient;

type Json = null | boolean | number | string | readonly Json[] | {
    readonly [key: string]: Json;
};

export type BodySpec = {
    readonly required: boolean;
    readonly schema: string;
};

export type HeaderSpec = {
    readonly name: string;
    readonly required: boolean;
    readonly schema: string;
};

declare const generatedBrand: unique symbol;

export interface TinfraSources {
    readonly express: ExpressSourceOptions;
    readonly fastify: FastifySourceOptions;
    readonly fiber: FiberSourceOptions;
    readonly gin: GinSourceOptions;
    readonly openapi: OpenApiSourceOptions;
    readonly typespec: TypeSpecSourceOptions;
    readonly descriptor: {
        readonly path: string;
        readonly methods?: readonly string[];
    };
    readonly web: {
        readonly path?: string;
        readonly driver?: 'playwright' | 'puppeteer';
    };
}

export type ServiceSource = {
    readonly [K in keyof TinfraSources]: {
        readonly kind: K;
    } & TinfraSources[K];
}[keyof TinfraSources];

/** Options of `Tinfra.introspect`. */
export interface IntrospectOptions {
    /** Directory that holds the generated files; the schema goes to `<dir>/<name>/schema.ts`. */
    readonly dir: string;
    /** Compare with the file on disk instead of writing it; see {@link IntrospectResult.stale}. */
    readonly check?: boolean;
    /** Directory the migration command runs in; defaults to the working directory. */
    readonly cwd?: string;
    /** Cancels the run and releases the database. */
    readonly signal?: AbortSignal;
}

/** What `Tinfra.introspect` reports. */
export interface IntrospectResult {
    /** The generated file: written, or compared with when `check` was set. */
    readonly path: string;
    /** What was read from the database. */
    readonly schema: DatabaseSchema;
    /** The file is missing or differs from the schema; with `check` nothing was written. */
    readonly stale: boolean;
}

export interface OpenOptions {
    readonly plugins?: readonly Plugin[];
    readonly signal?: AbortSignal;
}

/** Declares one test in a runner: its name, the runner's own options and its body, called with what the runner knows. */
export type RunnerTest<O extends object> = (name: string, options: O, fn: (context?: Partial<TestContext>) => unknown) => unknown;

/**
 * What Tinfra needs from a test runner. Vitest, `node:test` and others implement it with a few lines;
 * Tinfra never imports any of them.
 *
 * @typeParam O - The runner's own per-test options (timeouts, retries...), passed through untouched.
 * @remarks `afterAll` must be per test file. Scopes are opened by the first test that runs, never in
 * a hook, because a runner may run hooks before the file has declared its tests (`node:test` does).
 * `connection` returns what `tinfra test` handed to this process.
 */
export interface Runner<O extends object = object> {
    /** Declares a test; `skip` and `only` declare a skipped or focused one. */
    readonly test: RunnerTest<O> & {
        readonly skip: RunnerTest<O>;
        readonly only: RunnerTest<O>;
    };
    /**
     * Runs `fn` once after the last test of the file. `timeoutMs` is how long the hook may take: the
     * cleanup deadline of the project and a margin, so that the failure of Tinfra, which names what
     * was not released, arrives before that of the runner. Pass it on as the timeout of the hook.
     */
    afterAll(fn: () => unknown, timeoutMs?: number): unknown;
    /**
     * The `Host.connection` that `tinfra test` handed to this process; `undefined` outside it, where
     * each file acquires what its tests need. It is a secret: return it, and put it nowhere else.
     */
    connection(): string | undefined;
}

/** Everything `bind` accepts next to a resource. */
export type BindOptions = ClientOptions & BindingOptions;

type ClientKey = 'client' | 'contract' | 'schema' | 'store' | 'documents';

export type Refuse<Refused extends boolean, Key extends string> = [Refused] extends [true] ? {
    readonly [K in Key]: never;
} : unknown;

type Both<A extends boolean, B extends boolean> = [A, B] extends [true, true] ? true : false;

/** `K` is written in `O` with a value; the optional property of a widened variable is not. */
type Has<O, K extends string> = O extends Readonly<Record<K, unknown>> ? (undefined extends O[K] ? false : true) : false;

type Written<O, K> = K extends string ? ([Has<O, K>] extends [true] ? K : never) : never;

type Rivals<K, All = K> = K extends unknown ? Exclude<All, K> : never;

type OnePrimary<K> = [Rivals<K>] extends [never] ? unknown : {
    readonly [P in Rivals<K> & string]: never;
};

export type Lacks<R, K extends keyof Resource> = R extends unknown ? K extends keyof R ? [Exclude<R[K], undefined>] extends [never] ? true : false : false : false;

export type Borrowed<R> = R extends {
    readonly provider: {
        readonly ownership: infer P;
    };
} ? [P] extends ['borrowed'] ? true : false : false;

export type LacksUrl<R> = string extends keyof OutputsOf<R> ? false : OutputsOf<R> extends {
    readonly url: string;
} ? false : true;

/** The endpoints `R` certainly offers; `unknown` leaves the question to planning. */
type Offered<R> = 'endpoints' extends keyof R ? [Exclude<R['endpoints'], undefined>] extends [never] ? object : R extends {
    readonly endpoints: infer E;
} ? E : unknown : unknown;

type OrUrl<N> = [N] extends [never] ? 'url' : N;

type WantedName<Q> = 'name' extends keyof Q ? Q extends {
    readonly name?: infer N;
} ? OrUrl<Exclude<N, undefined>> : 'url' : 'url';

/** The endpoint a client factory states it needs; nothing for any other factory. */
type Requirement<F> = F extends {
    readonly endpoint: infer Q extends {
        readonly protocol: string;
    };
} ? {
    readonly protocol: Q['protocol'];
    readonly name: WantedName<Q>;
} : never;

type Speaks<E, Q> = Q extends {
    readonly protocol: infer P;
    readonly name: infer N;
} ? string extends N ? true : N extends keyof E ? E[N] extends {
    readonly protocol: infer X;
} ? [X & P] extends [never] ? false : true : false : false : true;

type Offers<R, Q> = R extends unknown ? unknown extends Offered<R> ? true : Speaks<Offered<R>, Q> : true;

type Unmet<R, Q> = Q extends unknown ? ([Offers<R, Q>] extends [false] ? Q : never) : never;

export type Reach<R, Q> = [Unmet<R, Q>] extends [never] ? unknown : {
    readonly incompatibleEndpoint: never;
};

type Reachable<R, O> = (O extends {
    readonly client?: infer F;
} ? {
    readonly client?: Reach<R, Requirement<F>>;
} : unknown) & (O extends {
    readonly clients?: infer M;
} ? {
    readonly clients?: {
        readonly [A in keyof M]: Reach<R, Requirement<M[A]>>;
    };
} : unknown);

type ClientRules<R, O> = ('contract' extends keyof O ? unknown : Refuse<Has<O, 'credentials'>, 'credentials'>) & Refuse<Both<Has<O, 'contract'>, LacksUrl<R>>, 'contract'> & ('client' extends keyof O ? unknown : 'clients' extends keyof O ? unknown : Refuse<Has<O, 'clientScope'>, 'clientScope'>) & ([Extract<keyof O, ClientKey | 'clients'>] extends [never] ? unknown : NoLocalClient<R>);

type LifetimeRules<R, O> = Refuse<Both<Has<O, 'fresh'>, Has<O, 'isolate'>>, 'fresh'> & ('isolate' extends keyof O ? unknown : Refuse<Has<O, 'keep'>, 'keep'>) & Refuse<Both<Has<O, 'isolate'>, Lacks<R, 'isolation'>>, 'isolate'> & Refuse<Both<Has<O, 'isolate'>, Borrowed<R>>, 'isolate'> & Refuse<Both<Has<O, 'fresh'>, Borrowed<R>>, 'fresh'>;

/** The options that are objects, whose own keys a captured `O` would not check. */
interface Nested {
    readonly credentials: HttpCredentials;
    readonly documents: DocumentOptions;
    readonly expect: NonNullable<Resource['expect']>;
}

type KeysOf<S> = S extends unknown ? keyof S : never;

type Excess<V, K extends keyof Nested> = Exclude<KeysOf<NonNullable<V>>, KeysOf<Nested[K]>>;

type ExactNested<O> = {
    readonly [K in keyof O & keyof Nested]?: [Excess<O[K], K>] extends [never] ? unknown : {
        readonly [X in Excess<O[K], K>]: never;
    };
};

/** What the options `O` must also satisfy next to `R`; a refused option has the type `never`. */
export type Admitted<R, O> = {
    readonly [K in Exclude<keyof O, keyof ClientOptions | keyof BindingOptions>]: never;
} & ExactNested<O> & OnePrimary<Written<O, ClientKey>> & Reachable<R, O> & ClientRules<R, O> & LifetimeRules<R, O>;

/** `client` and `clients` are what the test receives next to the outputs. */
export type Reserved<R> = [Extract<keyof OutputsOf<R>, 'client' | 'clients'>] extends [never] ? unknown : {
    readonly reservedOutputName: never;
};

type Loose = string & Record<never, never>;

type Speaking<E, P> = {
    [K in keyof E]: E[K] extends {
        readonly protocol: P;
    } ? K : never;
}[keyof E] & string;

type Selectable<E> = {
    [K in keyof E]: E[K] extends {
        readonly protocol: infer P;
    } ? {
        readonly protocol: P;
        readonly name?: Speaking<E, P> | Loose;
    } : never;
}[keyof E] | {
    readonly protocol: Loose;
    readonly name?: Loose;
};

type Selector<R> = {
    readonly endpoint?: Selectable<Offered<R>>;
};

/**
 * Refuses nothing: the contextual type of the callbacks written in the options, which also lets the
 * editor suggest the endpoints of `R` that speak the protocol written next to the name.
 *
 * It names every option: next to a generic call that returns a function, such as `webClient(...)`,
 * TypeScript first checks the options before it has inferred `O`, and a key missing here fails that
 * check. It must not be a union, as `BindingOptions` is: a variable of a union type would then be
 * inferred as only one of its members.
 */
export type Suggested<R> = ClientOptions & Pick<BindingOptions, keyof BindingOptions> & {
    readonly client?: Selector<R>;
    readonly clients?: Readonly<Record<string, Selector<R>>>;
};

type ClientOf<F> = F extends (...args: never[]) => infer P ? Awaited<P> : never;

type ContractClient<C> = C extends Generated<infer G> ? G : C extends HttpContract ? HttpClient<C> : never;

type PrimaryOf<O> = O extends {
    readonly client: infer F;
} ? {
    readonly client: ClientOf<F>;
} : O extends {
    readonly contract: infer C;
} ? {
    readonly client: ContractClient<C>;
} : O extends {
    readonly schema: infer S extends DatabaseSchema;
} ? {
    readonly client: RelationalClient<S>;
} : O extends KeyedClient ? {
    readonly client: KeyedClientOf<O>;
} : unknown;

type NamedOf<O> = O extends {
    readonly clients: infer M;
} ? [keyof M] extends [never] ? unknown : {
    readonly clients: {
        readonly [A in keyof M]: ClientOf<M[A]>;
    };
} : unknown;

type ScopeOf<O> = [Has<O, 'clientScope'>] extends [true] ? {
    readonly clientScope: 'test';
} : unknown;

type Requires<O> = (O extends {
    readonly client?: infer F;
} ? Requirement<F> : never) | (O extends {
    readonly clients?: infer M;
} ? {
    readonly [A in keyof M]: Requirement<M[A]>;
}[keyof M] : never);

type Mark<Set extends boolean, Key extends string> = [Set] extends [true] ? {
    readonly [K in Key]: true;
} : unknown;

/** What the binding options ask of the resource, kept so that `with` can ask its replacement. */
type Demands<O> = Mark<Has<O, 'isolate'>, 'isolates'> & Mark<Has<O, 'fresh'>, 'freshens'> & Mark<Has<O, 'contract'>, 'needsUrl'> & ([Requires<O>] extends [never] ? unknown : {
    readonly requires: Requires<O> extends infer Q ? (Q extends unknown ? Q : never) : never;
});

/**
 * The record `bind` adds for `R` with the options `O`. The condition always holds; it keeps the
 * name `Bound`, which is not exported, out of the declarations a project emits.
 */
export type Bound<R, O> = [O] extends [unknown] ? (PrimaryOf<O> extends {
    readonly client: infer C;
} ? ClientBinding<OutputsOf<R>, C> : BoundResource<R>) & NamedOf<O> & ScopeOf<O> & Demands<O> : never;

/** The bindings a {@link Tinfra} knows, by name. */
export type Bindings = Readonly<Record<string, ResourceBinding<Record<string, string>> | ValueBinding<unknown, ScopeKind>>>;

/** The names bound in `B`. */
export type Names<B extends Bindings> = keyof B & string;

/** Scopes whose values a binding of scope `S` may use: its own and the longer-lived ones. */
type Visible<S extends ScopeKind> = S extends 'session' ? 'session' : S extends 'suite' ? 'session' | 'suite' : ScopeKind;

/** The outputs a resource exposes. */
export type OutputsOf<R> = R extends Resource<infer O> ? O : never;

/** What binding a local resource records: the view its leases carry. Nothing for any other. */
type LocalPart<R> = R extends {
    readonly provider: {
        readonly local: true;
        acquire(...args: never[]): Promise<{
            readonly view: infer V extends object;
        }>;
    };
} ? {
    readonly view: V;
} : unknown;

/** What a test receives from `R`: the view of a local resource, the outputs of any other. */
export type ViewOf<R> = LocalPart<R> extends {
    readonly view: infer V;
} ? V : OutputsOf<R>;

/** The record `bind` adds for a resource. */
export type BoundResource<R> = ResourceBinding<OutputsOf<R>> & LocalPart<R>;

/** Refuses client options on a local resource: the test receives its view, not `{ url, client }`. */
export type NoLocalClient<R> = unknown extends LocalPart<R> ? unknown : {
    readonly localResourceTakesNoClient: never;
};

/**
 * Typed stand-ins for the resources bound so far.
 *
 * A resource factory receives them and turns them into `ref(handle, 'output')` inputs; a misspelled
 * name or output does not compile.
 */
export type Handles<B extends Bindings> = {
    readonly [K in keyof B as B[K] extends ResourceBinding<Record<string, string>> ? K : never]: B[K] extends ResourceBinding<infer O> ? Handle<O> : never;
};

/** The `client` and the named `clients` of a binding, whichever it declares. */
type ClientsOf<Binding> = (Binding extends {
    readonly client: infer C;
} ? {
    readonly client: C;
} : unknown) & (Binding extends {
    readonly clients: infer M;
} ? {
    readonly clients: M;
} : unknown);

/**
 * What a binding yields to the test: the outputs of a resource (the view, for a local one), or the
 * value its factory built.
 */
export type ValueOf<Binding, S extends ScopeKind = 'test'> = Binding extends ResourceBinding<infer O> ? Binding extends {
    readonly view: infer View;
} ? View : Readonly<O> & (Binding extends {
    readonly clientScope: 'test';
} ? S extends 'test' ? ClientsOf<Binding> : unknown : ClientsOf<Binding>) : Binding extends ValueBinding<infer V, ScopeKind> ? V : never;

/** The values a factory of scope `S` may be given: resources, and values that live at least as long. */
export type Values<B extends Bindings, S extends ScopeKind = 'test'> = {
    readonly [K in keyof B as B[K] extends ValueBinding<unknown, infer T> ? T extends Visible<S> ? K : never : K]: ValueOf<B[K], S>;
};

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

type IsUnion<T, Whole = T> = T extends unknown ? ([Whole] extends [T] ? false : true) : never;

type One<Name> = IsUnion<Name> extends true ? never : Name;

/** The names a list certainly holds: a position with a single name, before or after any rest. */
type Certain<N> = N extends readonly [infer Head, ...infer Rest] ? One<Head> | Certain<Rest> : N extends readonly [...infer Rest, infer Last] ? One<Last> | Certain<Rest> : never;

type Flat<T> = {
    [K in keyof T]: T[K];
} & {};

declare const none: unique symbol;

/**
 * One open level of a run. Closing it releases what it opened, in reverse order.
 *
 * @remarks `AsyncDisposable`: `await using scope = await t.runtime.session([...])` closes it for you.
 */
export interface Scope<B extends Bindings, N extends string, S extends ScopeKind = 'test', V = Selected<B, N, S>> extends AsyncDisposable {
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
export interface SessionScope<B extends Bindings, N extends string, V = Selected<B, N, 'session'>> extends Scope<B, N, 'session', V> {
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
    suite<const M extends readonly Names<B>[]>(names: M): Promise<SuiteScope<B, M[number], Requested<Selected<B, M[number], 'suite'>, M>>>;
    /**
     * Opens the scope of one test directly inside this session; every `test` value is built fresh.
     *
     * @param names - The bindings wanted, acquired like those of {@link SessionScope.suite}.
     * @returns The test scope; close it when the test ends.
     * @throws Like {@link SessionScope.suite}, and if a `suite` value is needed: only a suite opens it.
     */
    test<const M extends readonly Names<B>[]>(names: M): Promise<Scope<B, M[number], 'test', Requested<Selected<B, M[number]>, M>>>;
}

/** The scope of one test file, opened with `SessionScope.suite`. */
export interface SuiteScope<B extends Bindings, N extends string, V = Selected<B, N, 'suite'>> extends Scope<B, N, 'suite', V> {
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
    test<const M extends readonly Names<B>[]>(names: M): Promise<Scope<B, M[number], 'test', Requested<Selected<B, M[number]>, M>>>;
}

/** What replaces a local resource has to hand out the same view. */
type LocalResource<View> = Resource<Record<string, string>, unknown, View>;

/** What `Tinfra.with` accepts: a new definition for any name already bound. */
export type Overrides<B extends Bindings> = {
    readonly [K in Names<B>]?: B[K] extends {
        readonly view: infer View;
    } ? LocalResource<View> | ((handles: Handles<B>) => LocalResource<View>) : B[K] extends ResourceBinding<Record<string, string>> ? Resource | ((handles: Handles<B>) => Resource) : (values: Values<B>) => unknown;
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
     * @throws `RangeError` if it is out of range.
     * @example
     * ```ts
     * export default tinfra.configure({ cleanupTimeoutMs: 90_000 }).use(docker());
     * ```
     */
    configure(settings: {
        readonly cleanupTimeoutMs?: number;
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

type Recheck<Old, R> = R extends Resource ? Reserved<R> & (Old extends {
    readonly requires: infer Q;
} ? Reach<R, Q> : unknown) & (Old extends {
    readonly needsUrl: true;
} ? Refuse<LacksUrl<R>, 'missingUrl'> : unknown) & (Old extends {
    readonly isolates: true;
} ? Refuse<Lacks<R, 'isolation'>, 'cannotIsolate'> & Refuse<Borrowed<R>, 'cannotIsolate'> : unknown) & (Old extends {
    readonly freshens: true;
} ? Refuse<Borrowed<R>, 'cannotStartFresh'> : unknown) & (Old extends {
    readonly client: unknown;
} | {
    readonly clients: unknown;
} ? NoLocalClient<R> : unknown) : unknown;

/**
 * The overrides of `with`. Its name is what TypeScript infers `V` through when it compares two
 * declarations of `with`; written inline it would infer the whole intersection.
 */
export type Checked<B extends Bindings, V> = V & Rechecked<B, V>;

/** Asks each replacement of `V` for what its binding already needs, and refuses unbound names. */
export type Rechecked<B extends Bindings, V> = {
    readonly [K in keyof V]: K extends keyof B ? B[K] extends ResourceBinding<Record<string, string>> ? Recheck<B[K], Exclude<Replacement<V[K]>, undefined>> : unknown : never;
};

type OptionKey = 'clients' | 'clientScope' | 'isolates' | 'freshens' | 'needsUrl' | 'requires';

type Kept<Old> = [Extract<keyof Old, OptionKey>] extends [never] ? unknown : Pick<Old, Extract<keyof Old, OptionKey>>;

/** The outputs and view of the replacement, with the clients and options of the binding. */
type Rebound<Old, R> = undefined extends R ? Old : Old extends ResourceBinding<Record<string, string>> ? R extends Resource ? (Old extends {
    readonly client: infer C;
} ? ClientBinding<OutputsOf<R>, C> : BoundResource<R>) & Kept<Old> : Old : Old;

/**
 * The bindings of the child `with` returns. Only the names are mapped: the key of `NoBindings` is
 * not exported, so a project that spelled it out could not emit its declarations.
 */
export type Replaced<B extends Bindings, V> = [keyof V] extends [never] ? B : NoBindings & {
    readonly [K in keyof B & string]: K extends keyof V ? Rebound<B[K], Replacement<V[K]>> : B[K];
};

type SourceOptions = {
    readonly source?: ServiceSource;
    readonly openapi?: never;
} | {
    readonly source: ServiceSource;
    readonly openapi?: string;
};

/**
 * What a binding can set next to its definition: a source, a startup deadline, isolation, a fresh instance per scope, keeping and an expectation of use.
 *
 * `expect` declares that the resource must have been used during the session, for projects that
 * redirect a service to a simulator and want a silent redirect failure to fail the run. `used`
 * receives the outputs of the resource and returns whether it was used (a throw, or no answer
 * within `expect.timeoutMs`, 30 000 ms by default, counts as not verified); `reason` is added to the failure message. It runs once,
 * after the tests and before the resource is released, and only for a resource that was started
 * in that session. It is
 * skipped when the session already failed, and it cannot be combined with `isolate`, `fresh` or a
 * dependency on one of them. With `tinfra test` it runs once at the end of the run; with `start`,
 * `session` or `use()` outside `tinfra test` it runs when that scope closes. Tinfra never
 * prints the outputs.
 *
 * @example
 * ```ts
 * tinfra.bind('discord', service({ command: ['node', 'sim.js'], ready: { type: 'http', path: '/health' } }), {
 *   expect: {
 *     used: async ({ url }) => (await (await fetch(`${url}/requests`)).json()).length > 0,
 *     reason: 'the Core never reached the simulator',
 *   },
 * });
 * ```
 */
export type BindingOptions = SourceOptions & Pick<Resource, 'expect'> & {
    /** Bounds acquisition, readiness and required preparation; `ready.timeoutMs` only the probe. */
    readonly startupTimeoutMs?: number;
    readonly isolate?: IsolationScope;
    readonly fresh?: IsolationScope;
    readonly keep?: 'on-failure';
};

export type WebBindingMetadata = {
    readonly command: readonly string[];
    readonly cwd: string;
    readonly port: number;
    readonly driver: 'playwright' | 'puppeteer';
    /** Tests whether text contains an explicitly configured service environment value. */
    readonly containsProtected: (text: string) => boolean;
};

export interface TinfraInspection {
    /** Returns the discovery sources declared on resource bindings. */
    sources(): Readonly<Record<string, SourceBinding>>;
    /** Returns the generation capabilities contributed by configured resources and importers. */
    generators(): readonly GeneratorCapability[];
    /**
     * Returns safe, explicit execution metadata for a direct web service binding, without building
     * resource factories or exposing environment values.
     */
    webBinding(name: string): WebBindingMetadata | undefined;
    /**
     * Returns the executables declared with `requires` that are not on the `PATH` of the services of
     * `names` (every binding by default) and of what they need, without starting anything.
     */
    missingBinaries(names?: readonly string[]): readonly MissingBinary[];
}

export interface TinfraTesting<Description> {
    /** Reads the configuration of this project's managed test runner. */
    testing(): {
        readonly inferNeeds: boolean;
    };
    /** The managed runner infers test bindings by default. Set `inferNeeds` to false to host all resources without analysis. */
    testing(options: {
        readonly inferNeeds: boolean;
    }): Description;
}

/** `get`, as `Running.start` declares it inline: a consumer's declarations cannot name it. */
export type Get<B extends Bindings> = Awaited<ReturnType<Running<B>['start']>>['get'];

type TestBindings<B extends Bindings> = Omit<Selected<B, Names<B>>, 'use'> & {
    readonly use: Get<B>;
};

/** What `Tinfra.start` and `Tinfra.run` need. */
interface Selection<N extends readonly string[]> {
    /** Bindings acquired up front, with what they need; `[]` acquires nothing yet. */
    readonly needs: N;
    /** Aborting releases everything; also while it is being acquired. */
    readonly signal?: AbortSignal;
}

/** Declares one test with inferred or explicitly selected bindings. */
export interface TinfraRegister<B extends Bindings, O extends object> {
    <const N extends readonly Names<B>[]>(name: string, options: TinfraTestOptions<N, O>, fn: (values: Requested<Selected<B, N[number]>, N>, context: TestContext) => unknown): void;
    /** Infer the callback bindings with `tinfra test`, or use the standalone `use` helper. */
    (name: string, fn: (values: TestBindings<B>, context: TestContext) => unknown): void;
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
    start<const N extends readonly Names<B>[]>(options: Selection<N>): Promise<AsyncDisposable & {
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
            <const K extends readonly (keyof B & string)[]>(names: K): Promise<{
                [I in keyof K]: Selected<B, K[I]>[K[I]];
            }>;
        };
        /** Releases everything. Calling it again, or disposing, does not report the failure twice. */
        readonly close: () => Promise<void>;
    }>;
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
    run<const N extends readonly Names<B>[], R>(options: Selection<N>, fn: (values: Requested<Selected<B, N[number]>, N>, context: {
        readonly get: Get<B>;
        readonly signal: AbortSignal;
    }) => R): Promise<Awaited<R>>;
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
        host(names?: readonly Names<B>[], options?: Pick<StartOptions, 'signal' | 'onProgress'> & {
            readonly preload?: readonly Names<B>[];
        }): Promise<Host>;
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
        session<const N extends readonly Names<B>[]>(names: N, options?: StartOptions): Promise<SessionScope<B, N[number], Requested<Selected<B, N[number], 'session'>, N>>>;
    };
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

/** What the callback of `withSession` receives. */
export interface Session {
    /** Unique id of this session, also the `tinfra.session` label of the containers it created. */
    readonly id: string;
    /** The outputs of every resource, by resource name. */
    readonly outputs: Readonly<Record<string, Record<string, string>>>;
    /** Describes the isolated copies that still exist, such as the ones kept after a failed test. */
    kept(): Promise<readonly string[]>;
}

export interface SessionOptions {
    /** Cancels the session: what was acquired is released and `withSession` rejects with the reason. */
    readonly signal?: AbortSignal;
    /** How many resources of the same level start at once; default 4. */
    readonly concurrency?: number;
    /** Platform services providers may use, such as the container runtime. */
    readonly capabilities?: Capabilities;
    /**
     * One deadline for releasing everything, independent of failure or cancellation; default 60 000.
     * A positive integer, at most 2 147 483 647.
     */
    readonly cleanupTimeoutMs?: number;
    /** Called while resources are acquired, for example with the lines of an image build. */
    readonly onProgress?: (event: ProgressEvent) => void;
}

/** Where an image comes from when the project builds it instead of pulling it. */
export interface BuildSpec {
    /** Directory sent to the builder; the Dockerfile and what it copies are inside it. */
    readonly context: string;
    /** Dockerfile path, relative to `context`; defaults to `Dockerfile`. */
    readonly dockerfile?: string;
    /** Stage of a multi-stage Dockerfile to build; defaults to the last one. */
    readonly target?: string;
    /** Build arguments (`ARG`). */
    readonly args?: Readonly<Record<string, string>>;
}

/** How a build runs. */
export interface BuildOptions {
    /** Cancels the build. */
    readonly signal: AbortSignal;
    /** Called with each line the builder prints while it works (steps, output of commands). */
    readonly onProgress?: (line: string) => void;
}

/** What to run: one container, described independently of the platform that runs it. */
export interface ContainerSpec {
    readonly image: string;
    /** Pull only when missing (default), always, or never. */
    readonly pull?: 'missing' | 'always' | 'never';
    /** Environment variables. They often hold secrets: adapters never put them in errors. */
    readonly env?: Readonly<Record<string, string>>;
    /** Container ports to publish on 127.0.0.1, randomly unless specified in `hostPorts`. */
    readonly ports: readonly number[];
    /**
     * Host ports keyed by container port.
     *
     * @remarks Pinned ports collide when sessions run together; random ports avoid this.
     */
    readonly hostPorts?: Readonly<Record<number, number>>;
    /** Overrides the image command. */
    readonly command?: readonly string[];
    /**
     * Host paths bound into the container, and container paths backed by an anonymous volume that is
     * created with the container and deleted with it. Targets are absolute, unique and without `:`,
     * and a bind source is absolute. A source that does not exist is the caller's to reject: engines
     * differ on whether they create it.
     */
    readonly mounts?: readonly ({
        readonly type: 'bind';
        readonly source: string;
        readonly target: string;
        readonly readOnly?: boolean;
    } | {
        readonly type: 'volume';
        readonly target: string;
    })[];
    /**
     * `host` shares the network namespace of the host: nothing is published, `ports` must be empty
     * and the container listens on the host's own ports. Absent, the container has its own network.
     */
    readonly network?: 'host';
    /** Linux capabilities to add, by name without the `CAP_` prefix, such as `SYS_ADMIN`. */
    readonly capAdd?: readonly string[];
    /** Linux capabilities to drop, such as `ALL`; applied before `capAdd`. */
    readonly capDrop?: readonly string[];
    /**
     * Milliseconds the container gets to stop after its stop signal before it is killed; an integer
     * from 0, default 10 000. An engine that takes whole seconds rounds up.
     */
    readonly stopTimeoutMs?: number;
    /** Removes the container as soon as it exits, which is what lets a short-lived helper leave nothing behind. */
    readonly autoRemove?: boolean;
    /** Labels set on the container; they let leftovers be found and removed later. */
    readonly labels: Readonly<Record<string, string>>;
}

/**
 * One start of a container. A runtime whose containers can start again must report `startedAt`
 * from `inspect`, so that readiness fails instead of trusting what an earlier run showed; without
 * it, one `RunningContainer` stands for one start and what was seen of it counts until the end.
 */
export interface RunningContainer {
    readonly id: string;
    /** Where published ports are reachable from the test process. */
    readonly host: string;
    /** Container port to the host port it was published on. */
    readonly ports: Readonly<Record<number, number>>;
    /** Runs a command inside the container and waits for it. */
    exec(command: readonly string[], options: {
        readonly signal: AbortSignal;
    }): Promise<{
        exitCode: number;
        stdout: string;
    }>;
    /**
     * What the container wrote to stdout and stderr so far.
     *
     * With `sinceStart`, a runtime must give all that was written since the last start of the
     * container, also what came before this call, and nothing written before that start: readiness
     * relies on it, so that a line of an earlier run cannot pass. The engine decides where that
     * start is, never the clock of the caller.
     */
    logs(options?: {
        readonly sinceStart?: boolean;
    }): Promise<string>;
    /**
     * Whether the container still runs and, when its image has a health check, what that says. A
     * platform without it refuses `imageHealth` readiness and notices an exit only as failing probes.
     */
    inspect?(options: {
        readonly signal: AbortSignal;
    }): Promise<{
        readonly running: boolean;
        readonly health?: 'starting' | 'healthy' | 'unhealthy';
        /** When it last started, in the engine's words; another value means it started again. */
        readonly startedAt?: string;
    }>;
    /**
     * Stops the container, giving it `stopTimeoutMs` to exit, then removes it and its anonymous
     * volumes. An aborted `signal` skips what is left of the grace and removes it at once. Removing a
     * container that is already gone succeeds.
     */
    remove(options: {
        readonly signal: AbortSignal;
    }): Promise<void>;
}

/** The port every container platform implements; resources only ever see this. */
export interface ContainerRuntime {
    /**
     * Pulls the image if needed, then creates and starts a container.
     *
     * @param spec - What to run.
     * @param options - `signal`: aborting it cancels the start and removes whatever was created.
     * @returns The running container.
     * @throws If the container cannot be started; the container is removed first, and a removal that
     * fails follows that failure in an `AggregateError`.
     */
    run(spec: ContainerSpec, options: {
        readonly signal: AbortSignal;
    }): Promise<RunningContainer>;
    /**
     * Builds the image of a Dockerfile and returns the reference to run. The reference is the same
     * for the same options (see `imageTag`), so a build whose context did not change is cached.
     *
     * @throws With the end of the builder's output when the build fails.
     */
    build(spec: BuildSpec, options: BuildOptions): Promise<string>;
    /** Lists container IDs matching the exact label, including stopped containers. */
    listByLabel(label: {
        readonly key: string;
        readonly value: string;
    }): Promise<readonly string[]>;
    /** Lists the containers that carry the label `key`, stopped ones included, with its value on each. */
    list(key: string): Promise<readonly {
        readonly id: string;
        readonly value: string;
    }[]>;
    /** Removes the containers by id; one that is already gone is not an error. */
    removeAll(ids: readonly string[], options: {
        readonly signal: AbortSignal;
    }): Promise<void>;
}

/** What a resource that can isolate itself receives when it prepares for a session. */
export interface IsolationContext {
    /** Unique id of this session; prefix whatever is created with it, so leftovers can be found. */
    readonly session: string;
    readonly signal: AbortSignal;
}

/** A private copy of a resource's outputs, owned by one scope. */
export interface Fork {
    /** The outputs the scope sees for this resource; they replace the shared ones. */
    readonly outputs: Readonly<Record<string, string>>;
    /** Removes the copy; called when the scope closes, even if a test failed. */
    release(options: {
        readonly signal: AbortSignal;
    }): Promise<void>;
    /**
     * On a copy: describes how to reach it (a connection URL, say), without any I/O. Called instead
     * of `release` when its scope failed and the binding asked for `keep`.
     */
    keep?(): string;
    /**
     * On what `prepare` returned: describes every copy that still exists, such as the ones kept
     * after a failure, so the host can list them before it releases the session.
     */
    kept?(): Promise<readonly string[]>;
}

/**
 * How a resource that holds data gives each test or file its own private copy, so the user writes
 * and maintains nothing. The resource is shared by the whole session; this port makes the copies.
 *
 * @remarks `prepare` runs once, in the process that acquires the resource; `fork` runs in the
 * process that runs the tests, from the outputs `prepare` returned, so those must be plain strings.
 */
export interface Isolation {
    /** Whether copies offer `keep`; required by `bind(..., { keep })`. */
    readonly keeps?: true;
    /**
     * Gets the resource ready to be copied, once per session, and returns the outputs every fork
     * starts from (the shared outputs plus whatever the copies need).
     *
     * @param outputs - The outputs of the acquired resource.
     * @param context - The session id and a cancellation signal.
     * @returns The outputs for forks, and `release`, which removes the preparation and any copy left.
     */
    prepare(outputs: Readonly<Record<string, string>>, context: IsolationContext): Promise<Fork>;
    /**
     * The URL of the private template that `prepare` just made, where a declared migration runs before
     * anything copies it. Without it, an isolated binding cannot declare `migrate`.
     *
     * @param prepared - What `prepare` returned as `outputs`.
     * @returns The URL of a new database of this session and binding: never that of the shared server,
     * of a copy or of another binding.
     */
    templateUrl?(prepared: Readonly<Record<string, string>>): string;
    /**
     * Makes one private copy.
     *
     * @param outputs - What `prepare` returned.
     * @param context - The scope the copy lives in and a cancellation signal.
     * @returns The outputs of the copy and how to remove it.
     */
    fork(outputs: Readonly<Record<string, string>>, context: {
        readonly scope: IsolationScope;
        readonly signal: AbortSignal;
    }): Promise<Fork>;
}

/**
 * Platform services a provider may ask the session for.
 *
 * @remarks A missing capability is reported by the provider that needs it, with a message that says
 * what to register; it is never replaced by a no-op.
 */
export interface Capabilities {
    /** Where containers run, for example the result of `docker()` from `tinfra`. */
    readonly containers?: ContainerRuntime;
}

/**
 * A capability, tagged with the name it is registered under in {@link Capabilities}.
 *
 * @remarks `Tinfra.use` registers it there, so a new capability is a new key of `Capabilities`; `use`
 * needs no change.
 */
export type Plugin = {
    readonly [K in keyof Capabilities]-?: NonNullable<Capabilities[K]> & {
        readonly capability: K;
    };
}[keyof Capabilities];

/** What a resource reports while it is acquired, so a long step is not silent. */
export interface ProgressEvent {
    /** The key the resource has in the environment. */
    readonly resource: string;
    /** What is happening, as a line of text. */
    readonly message: string;
    /** The line is output of the step (for example what a build prints), not a step itself. */
    readonly detail?: true;
}

/** What a provider receives when the session acquires one resource. */
export interface AcquireContext {
    /** The key the resource has in the environment. */
    readonly id: string;
    /** Unique id of the running session; useful to label what the provider creates. */
    readonly session: string;
    /** Aborts when the session is cancelled or another resource failed; stop long work when it does. */
    readonly signal: AbortSignal;
    readonly capabilities: Capabilities;
    /** Tells the session what the provider is doing; `detail` marks output of a step; never throws. */
    report(message: string, detail?: 'detail'): void;
}

/**
 * A resource that has been acquired and is, or soon will be, usable.
 *
 * @typeParam Outputs - The named string values the resource exposes to dependents and to the test.
 * @typeParam View - The live object of a local resource.
 */
export interface Lease<Outputs extends Record<string, string>, View = unknown> {
    /** Values dependents can read through `ref`. They may be filled in until `Lease.ready` resolves. */
    readonly outputs: Outputs;
    /** The live object of a local resource: the test receives it instead of `outputs`. Never a thenable: returning it from `get` must not call a provider's `then`. */
    readonly view?: View;
    /** Rejects if the resource dies after `acquire`; the session then aborts and releases everything. */
    readonly failed?: Promise<never>;
    /** Resolves when the resource accepts work; rejects if it does not become ready in time. */
    ready(options: {
        readonly signal: AbortSignal;
    }): Promise<void>;
    /** Stops and removes what `acquire` created. Called once, in reverse acquisition order. */
    release(options: {
        readonly signal: AbortSignal;
    }): Promise<void>;
}

/**
 * How one kind of resource is acquired.
 *
 * @typeParam Config - The static configuration the resource carries.
 * @typeParam Outputs - The outputs of the lease it produces.
 */
export interface Provider<Config, Outputs extends Record<string, string>, View = unknown> {
    /** Human-readable kind, such as `container` or `process`. */
    readonly kind: string;
    /** `owned` resources are released by the session; `borrowed` ones already exist and are never touched. */
    readonly ownership: 'owned' | 'borrowed';
    /** Every output name a lease may expose; `plan` rejects a reference to any other name. */
    readonly outputs: readonly string[];
    /** Its leases carry a `view`, which lives in this process and never crosses to another one. */
    readonly local?: true;
    /**
     * Starts the resource.
     *
     * @param config - The resource configuration.
     * @param inputs - The configured inputs with every reference already resolved to its value.
     * @param context - Session facts and capabilities.
     * @remarks Errors must not include secrets: they are shown to the user verbatim.
     */
    acquire(config: Config, inputs: Readonly<Record<string, string>>, context: AcquireContext): Promise<Lease<Outputs, View> & ([View] extends [object] ? {
        readonly view: View;
    } : unknown)>;
}

/** What a generator plans and checks against; planning must not acquire resources. */
export interface GeneratorContext {
    readonly cwd: string;
    readonly outputRoot: string;
    readonly signal: AbortSignal;
}

/** A local, resource-free generation plan contributed by an adapter or resource. */
export interface GeneratorPlan {
    /** Project-relative paths emitted by this plan. */
    readonly outputs: readonly string[];
    /** Outputs that are missing or differ from the current local inputs. */
    readonly stale: readonly string[];
    /** A hint used when another planned generator claims one of these outputs. */
    readonly collisionHint?: string;
    write(): Promise<readonly string[]>;
}

/**
 * A generator capability exposed by an existing resource or importer. Its stable identity is used
 * only for dependency planning; it does not register a second user-maintained generator list.
 */
export interface GeneratorCapability {
    readonly id: string;
    readonly kind: string;
    /** Optional user-facing name for selecting this generator in CLI commands. */
    readonly name?: string;
    /** IDs of other generators that must write first; these are not inferred from resource refs. */
    readonly dependsOn: readonly string[];
    plan(context: GeneratorContext): Promise<GeneratorPlan>;
}

/** A host executable that a resource needs. */
export interface Requirement {
    /** Executable name looked up in `PATH`, or a path when it contains a path separator. */
    readonly bin: string;
    /** What to do when it is missing, shown next to the name. */
    readonly hint?: string;
}

/**
 * A set of named resources that one source describes, such as the services of a Compose file.
 *
 * @typeParam Outputs - The outputs of each resource, by name.
 * @remarks `Tinfra.include` binds every resource under its name, as if each had been written with `bind`. Annotating a value as `Importer` keeps only outputs: `satisfies` keeps the view of a local resource.
 */
export interface Importer<Outputs extends Record<string, Record<string, string>> = Record<string, Record<string, string>>> {
    readonly resources: {
        readonly [K in keyof Outputs & string]: Resource<Outputs[K]>;
    };
    /** Optional project-generation capability contributed by this resource adapter. */
    readonly generator?: GeneratorCapability;
}

/** Resources by name. The key is the identity used in plans, errors and session outputs. */
export type Environment = Readonly<Record<string, Resource>>;

/** A reference to an output of a resource object (see {@link ref}). */
export interface ResourceRef<K extends string = string> {
    readonly resource: {
        readonly kind: string;
    };
    readonly output: K;
    readonly type: 'tinfra.ref';
}

/**
 * A reference to an output of whatever is bound under a name in the environment that is finally
 * planned, so a scoped redefinition of that name re-points every dependent.
 */
export interface BindingRef<K extends string = string> {
    readonly binding: string;
    readonly output: K;
    readonly type: 'tinfra.ref';
}

/**
 * Typed stand-in for the resource bound under `binding`, created with {@link handle}.
 *
 * @typeParam Outputs - The outputs of the bound resource; exists only for the type checker.
 */
export interface Handle<Outputs extends Record<string, string> = Record<string, string>> {
    readonly type: 'tinfra.handle';
    readonly binding: string;
    readonly outputs?: Outputs;
}

/** A host executable that a binding declared with `requires` and that was not found. */
export interface MissingBinary {
    /** The binding that needs it. */
    readonly binding: string;
    readonly bin: string;
    readonly hint?: string;
}

export declare const httpMethods: readonly ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export type DiscoveryMethod = (typeof httpMethods)[number];

export interface OperationSelection {
    readonly id: string;
    readonly path: string;
    readonly method?: DiscoveryMethod;
}

/** Where an Express service is read from; the single operation is the one to import. */
export interface ExpressSourceOptions {
    readonly root: string;
    readonly entry: string;
    readonly operation: OperationSelection;
}

export interface FastifySourceOptions {
    readonly root: string;
    readonly entry: string;
    readonly operations: readonly OperationSelection[];
}

/** What the Go analyzer needs; Fiber and Gin read the same shape. */
export interface GoSourceOptions {
    readonly root: string;
    readonly analyzer?: string;
    readonly operations: readonly OperationSelection[];
}

export type FiberSourceOptions = GoSourceOptions;

export type GinSourceOptions = GoSourceOptions;

/**
 * The `source` of a binding whose contract is described by OpenAPI documents: `files` are
 * imported, one contract each, and joined into the contract of the binding.
 */
export interface OpenApiSourceOptions {
    /** The documents of the service, relative to the configuration directory; at least one. */
    readonly files: readonly string[];
    /** Directories the documents and their references may live in; defaults to the configuration directory. */
    readonly roots?: readonly string[];
    /** Parts of the documents to drop instead of rejecting; see `OpenApiIgnorable`. */
    readonly ignore?: readonly ('extensions' | 'security' | 'headers')[];
    /** Raises the slice limit of each document; defaults are 20 operations and 128 schemas. */
    readonly limits?: {
        readonly operations?: number;
        readonly schemas?: number;
    };
}

/**
 * The `source` of a binding whose contract is described by TypeSpec: `entry` is compiled and the
 * OpenAPI 3.1 document it describes is imported like an OpenAPI source.
 */
export interface TypeSpecSourceOptions extends Omit<OpenApiSourceOptions, 'files'> {
    /** The `.tsp` file of the service, relative to the configuration directory. */
    readonly entry: string;
}
````
