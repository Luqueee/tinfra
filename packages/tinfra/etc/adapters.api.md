# Public API: tinfra/adapters

<!-- Changes require maintainer review. -->

## Exports

````text
export * as componentSources { http: httpArtifacts, jsdelivr: jsdelivr, local: localFiles, npm: npmRegistry };

export * as conformance { component: runComponentConformance, componentResource: runComponentResourceConformance, componentSource: runComponentSourceConformance, container: runContainerConformance, document: runDocumentDriverConformance, keyValue: runKeyValueDriverConformance, relational: runRelationalDriverConformance, runner: runRunnerConformance, source: runSourceAdapterConformance, web: runWebDriverConformance };

export * as contracts { assembleHttp: assembleHttpContract, bundleSchemas: bundleSchemas, decodeWeb: decodeWebContract, jsonSchemaCodec: jsonSchemaCodec, parseRoute: parseRoutePattern, validateHttp: validateHttpOperations, validateSelections: validateSelections };

export * as digests { sha256: sha256, tree: treeDigest };

export * as drivers { documentClient: documentClient, keyValueClient: keyValueClient, mongo: mongoDriver, mysql: mysqlDriver, mysqlIsolation: mysqlIsolation, postgres: postgresDriver, postgresIsolation: postgresIsolation, redis: redisDriver, relationalClient: relationalClient, relationalIsolation: relationalIsolation, relationalSchemaSource: relationalSchemaSource };

export * as sourceAdapters { express: expressSourceAdapter, fastify: fastifySourceAdapter, fiber: fiberSourceAdapter, gin: ginSourceAdapter, nextAppRouter: nextAppRouter, observeWeb: observeWebAdapter, reactRouter: reactRouterFramework };

export declare const bundleSchemas: (schemas: readonly PortableSchema[]) => SchemaBundle;

export declare const runComponentConformance: typeof Packed.runComponentConformance;

export declare const runComponentSourceConformance: typeof Source.runComponentSourceConformance;

/** One check of a component conformance suite. */
export interface ComponentConformanceCheck {
    readonly name: string;
    /** Rejects when the source or the packed component breaks the contract. */
    run(): Promise<void>;
}

/** Describes a component. Pure: nothing is read, fetched or validated until an operation runs. */
export declare function defineComponent(component: Component): Component;

export interface ComponentSourceContext {
    readonly cwd: string;
    readonly signal: AbortSignal;
}

export interface ComponentSource {
    /** Set when the source never uses the network, so it also works offline. */
    readonly local?: boolean;
    fetch(artifact: ComponentArtifact, context: ComponentSourceContext): Promise<ReadableStream<Uint8Array>>;
}

export type ComponentRuntime = 'node' | 'bun';

export interface ComponentDeclaration {
    readonly version: string;
    readonly license: string;
    readonly notices: readonly string[];
    readonly files: readonly (string | ComponentFile)[];
    /** Logical path of a self-contained ESM module. */
    readonly entry?: string;
    readonly runtimes?: readonly ComponentRuntime[];
    /** Set when the content depends on a platform, such as `linux-x64`. */
    readonly target?: string;
    readonly packages?: readonly ComponentPackage[];
}

export interface Component {
    readonly id: string;
    readonly source: ComponentSource;
    /** A declaration to lock and build, or the descriptor `components.pack` wrote. */
    readonly manifest: ComponentDeclaration | ComponentDescriptor;
}

/**
 * The `<id>-<version>.json` that `components.pack` writes, trusted and self-contained; validated
 * when used. Typed loosely so that a JSON import of it fits.
 */
export interface ComponentDescriptor {
    readonly version: number;
    readonly manifest: object;
    readonly archive: {
        readonly file: string;
        readonly size: number;
        readonly sha256: string;
    };
}

/** Files below `base`, named by their relative path. */
export declare function httpArtifacts(base: string | URL, options?: HttpArtifactsOptions): ComponentSource;

/** Published npm files from jsDelivr, named `pkg@1.2.3/path` or `@scope/pkg@1.2.3/path`. */
export declare function jsdelivr(): ComponentSource;

/** Files below `root` (default `.`); relative roots resolve against the operation's `cwd`. */
export declare function localFiles(root?: string | URL): ComponentSource;

/** Files of exact npm packages, read from tarballs that match their pinned integrity. */
export declare function npmRegistry(options: NpmRegistryOptions): ComponentSource;

/**
 * The document driver of MongoDB, with exact identity: an `ObjectId` stays one, and a string spelled
 * the same is another identity. `int64` is read as `bigint`, and an `undefined` field is not stored.
 * Loads the `mongodb` library on use.
 *
 * @example
 * ```ts
 * await using client = await drivers.documentClient(
 *   drivers.mongo,
 *   { url: 'mongodb://127.0.0.1:27017' },
 *   { database: 'app', signal: AbortSignal.timeout(10_000) },
 * );
 * ```
 */
export declare const mongoDriver: DocumentDriver<ObjectId, true, true>;

/** MySQL as a {@link RelationalDriver}: connects with `mysql2` and reads `information_schema`. */
export declare const mysqlDriver: RelationalDriver;

/**
 * Gives each test or test file its own MySQL database, copied from a template that is prepared once
 * per session and binding; see `Resource.isolation`.
 *
 * @returns The isolation port of a MySQL resource.
 * @remarks Needs MySQL 8 or later and an account that may create databases.
 */
export declare function mysqlIsolation(): Isolation;

/** PostgreSQL as a {@link RelationalDriver}: connects with `pg` and reads `information_schema`. */
export declare const postgresDriver: RelationalDriver;

/**
 * Gives each test or test file its own PostgreSQL database, copied from a template that is prepared
 * once per session and binding; see `Resource.isolation`.
 *
 * @returns The isolation port of a PostgreSQL resource.
 * @remarks Needs PostgreSQL 13 or later and a role that may create databases.
 */
export declare function postgresIsolation(): Isolation;

/**
 * The key-value driver of the Redis protocol (RESP), so it serves Redis, Valkey, Dragonfly and KeyDB.
 *
 * Loads `ioredis` on use. It only uses commands those servers share.
 *
 * @example
 * ```ts
 * await using client = await drivers.keyValueClient(drivers.redis, { url: 'redis://127.0.0.1:6379' });
 * ```
 */
export declare const redisDriver: import("../../resources/index.js").KeyValueDriver<import("../../resources/index.js").KeyValueConnection & Required<Pick<import("../../resources/index.js").KeyValueConnection, "select">> & Required<Pick<import("../../resources/index.js").KeyValueConnection, "publish" | "channels" | "subscribe">>>;

/**
 * The rules every container resource must follow, as a list of violations (empty when it conforms).
 *
 * Checks that the name, protocol and default image are well formed (the image tag pinned, never
 * `latest`), that `build` is pure and works without options, that readiness is declared with a
 * non-empty command when it is `exec`, that the `expose` functions return text under free names,
 * and that every setting of {@link ContainerOverrides} is honoured with one merge rule. It starts
 * nothing and needs no Docker.
 *
 * @param spec - The technology under test, usually the `spec` of a resource factory.
 * @returns One message per violated rule.
 * @example
 * ```ts
 * expect(checkResourceSpec(redis.spec)).toEqual([]);
 * ```
 */
export declare function checkResourceSpec<Options, const Extra extends string>(spec: ContainerResourceSpec<Options, Extra>): readonly string[];

/**
 * Turns the spec of a technology into a resource factory. Its options are the technology's plus
 * `container`, the {@link ContainerOverrides} of how it runs.
 *
 * @typeParam Options - The options specific to the technology.
 * @typeParam Extra - Names of the derived outputs.
 * @param spec - The technology: defaults, endpoint protocol and a pure `build`.
 * @returns A function from options to a `Resource` with the outputs `url`, `host`, `port`,
 * `address` and those of `build().expose`, carrying `spec` so conformance checks can read it.
 * @throws When an output is named `host`, `port` or `address` (reserved), a container setting sits
 * next to the technology's options, or `container` would be dropped or contradicts them.
 * @remarks Merge rule, one for every technology: the user's value replaces the default; `env`
 * merges key by key, and cannot change what the technology owns. Run `checkResourceSpec` on every
 * new spec.
 * @example
 * ```ts
 * export const redis = defineContainerResource({
 *   name: 'redis',
 *   defaultImage: 'redis:7',
 *   defaultPort: 6379,
 *   protocol: 'redis',
 *   build: (_options, port) => ({
 *     ready: { type: 'exec', command: ['redis-cli', '-p', String(port), 'ping'] },
 *     expose: { url: ({ host, port }) => `redis://${host}:${port}` },
 *   }),
 * });
 * tinfra.bind('cache', redis({ container: { image: 'redis:7.2', hostPort: 6380 } }));
 * ```
 */
export declare function defineContainerResource<Options, const Extra extends string, const Protocol extends string, S = unknown, Connection extends KeyValueConnection = KeyValueConnection>(spec: Written<S, ContainerResourceSpec<never, string>> & ContainerResourceSpec<Options, Extra, Protocol> & {
    readonly keyValueDriver: KeyValueDriver<Connection>;
}): KeyValueResourceFactory<Options, Extra, IsolationFact<S>, Protocol, Connection>;

export declare function defineContainerResource<Options, const Extra extends string, const Protocol extends string, Driver extends RelationalDriver, S = unknown>(spec: Written<S, ContainerResourceSpec<never, string>> & ContainerResourceSpec<Options, Extra, Protocol> & {
    readonly relationalDriver: Driver;
}): RelationalResourceFactory<Options, Extra, IsolationFact<S>, Protocol, Driver>;

export declare function defineContainerResource<Options, const Extra extends string, const Protocol extends string, Driver extends DocumentDriver, S = unknown>(spec: Written<S, ContainerResourceSpec<never, string>> & ContainerResourceSpec<Options, Extra, Protocol> & {
    readonly documentDriver: Driver;
}): DocumentResourceFactory<Options, Extra, IsolationFact<S>, Protocol, Driver>;

export declare function defineContainerResource<Options, const Extra extends string, const Protocol extends string, S = unknown>(spec: Written<S, ContainerResourceSpec<never, string>> & ContainerResourceSpec<Options, Extra, Protocol>): ContainerResourceFactory<Options, Extra, IsolationFact<S>, Protocol>;

/**
 * The contract of a containerized technology: its defaults and a pure function from its own options.
 *
 * @typeParam Options - The options specific to the technology, all of them optional.
 * @typeParam Extra - Names of the derived outputs (for example `url`).
 * @typeParam Protocol - The protocol of the endpoint the server listens on.
 */
export interface ContainerResourceSpec<Options, Extra extends string, Protocol extends string = string> {
    /** Stable lowercase name, unique in the catalog. */
    readonly name: string;
    /** Image used unless the user overrides it; its tag must be pinned, never `latest`. */
    readonly defaultImage: string;
    /** Port the server listens on inside the image, unless the user overrides it. */
    readonly defaultPort: number;
    /** The protocol of that port, such as `postgres`; the resource declares it as the endpoint `url`. */
    readonly protocol: Protocol;
    /** Environment names the outputs depend on that `build` does not set; `container.env` cannot either. */
    readonly protectedEnv?: readonly string[];
    /**
     * Pure and deterministic: no I/O, the same result for the same arguments.
     *
     * @param options - The options of the technology.
     * @param port - The port the server is expected on; a probe that names a port uses this one.
     */
    build(options: Options | undefined, port: number): ContainerBuild<Extra>;
    /**
     * The database technology: lets Tinfra read the schema and open a typed client. Only databases a
     * resource starts offer it, so the client never reaches a borrowed database.
     */
    readonly relationalDriver?: RelationalDriver;
    /**
     * The key-value technology: lets Tinfra open a typed client of the keys. Only stores a resource
     * starts offer it, so the client never reaches a borrowed store. Not combined with `relationalDriver`.
     */
    readonly keyValueDriver?: KeyValueDriver;
    /**
     * The document technology: lets Tinfra open a typed client of the documents. Only databases a
     * resource starts offer it, so the client never reaches a borrowed database. Not combined with
     * the other drivers.
     */
    readonly documentDriver?: DocumentDriver;
    /**
     * Gives each test or test file a private copy of the resource, for `bind(..., { isolate })`.
     * With `migrate`, its port also says where the template is, through `templateUrl`.
     *
     * @returns The isolation port of the resource.
     */
    isolation?(): Isolation;
}

/**
 * The function `defineContainerResource` returns: call it to describe the resource.
 *
 * @typeParam Offers - What the resource offers besides its outputs, such as its key-value client.
 */
export type ContainerResourceFactory<Options, Extra extends string, Offers = unknown, Protocol extends string = string> = ((options?: Options & {
    readonly container?: ContainerOverrides;
}) => Offers & Described<Extra, Protocol>) & {
    readonly spec: ContainerResourceSpec<Options, Extra, Protocol>;
};

/**
 * The factory of a relational database: its declaration takes the generated `schema` of its rows.
 * Without `schema` the client has no tables, only `sql` if the driver proves it.
 */
export type RelationalResourceFactory<Options, Extra extends string, Offers, Protocol extends string, Driver extends RelationalDriver> = (<const Schema extends DatabaseSchema>(options: Options & {
    readonly container?: ContainerOverrides;
    readonly schema: Schema;
}) => Offers & Described<Extra, Protocol> & DataResource<RelationalClient<Schema, Driver>>) & ((options?: Options & {
    readonly container?: ContainerOverrides;
}) => Offers & Described<Extra, Protocol> & DataResource<SqlMember<Driver> & AsyncDisposable>) & {
    readonly spec: ContainerResourceSpec<Options, Extra, Protocol>;
};

/**
 * The factory of a key-value store: its tests get a client of what the connection of its driver
 * offers.
 */
export type KeyValueResourceFactory<Options, Extra extends string, Offers, Protocol extends string, Connection extends KeyValueConnection> = ((options?: Options & {
    readonly container?: ContainerOverrides;
}) => Offers & Described<Extra, Protocol> & DataResource<KeyValueClient<Connection>>) & {
    readonly spec: ContainerResourceSpec<Options, Extra, Protocol>;
};

/**
 * The factory of a document database: its declaration takes the logical `database` of the client
 * and, for validated documents, their `collections`. Without `database` there is no client.
 */
export type DocumentResourceFactory<Options, Extra extends string, Offers, Protocol extends string, Driver extends DocumentDriver> = (<const Collections extends DocumentSchemas | undefined = undefined>(options: Options & {
    readonly container?: ContainerOverrides;
    readonly database: string;
    readonly collections?: Collections;
}) => Offers & Described<Extra, Protocol> & DataResource<DocumentClient<Collections, Driver>>) & ContainerResourceFactory<Options, Extra, Offers, Protocol>;

export declare const runComponentResourceConformance: typeof Suite.runComponentResourceConformance;

/** One check of the component resource conformance suite. */
export interface ComponentResourceConformanceCheck {
    readonly name: string;
    /** Rejects when the resource breaks the contract. */
    run(): Promise<void>;
}

/**
 * Declares a resource that runs a service from a component of the shared cache, as a local process.
 * Nothing is fetched, imported or started until a session acquires it.
 *
 * Component code is trusted code that runs with your user's privileges; it is not sandboxed, and
 * verification only proves the files match the declaration.
 *
 * @typeParam Output - Names of the outputs.
 * @param options - The component, its entry and outputs, readiness and database drivers.
 * @returns The resource; bind it like any other.
 * @throws When the declaration is invalid: the message names the resource and the field.
 * @example
 * ```ts
 * const queue = defineComponentResource({ name: 'queue', component, outputs: ['url'] });
 * tinfra.bind('queue', queue, { fresh: 'test' });
 * ```
 */
export declare function defineComponentResource<const Output extends string, Driver extends RelationalDriver, const Schema extends DatabaseSchema>(options: ComponentResourceOptions<Output> & {
    readonly relationalDriver: Driver;
    readonly schema: Schema;
}): ComponentResource<Output> & DataResource<RelationalClient<Schema, Driver>>;

export declare function defineComponentResource<const Output extends string, Driver extends RelationalDriver>(options: ComponentResourceOptions<Output> & {
    readonly relationalDriver: Driver;
}): ComponentResource<Output> & DataResource<SqlMember<Driver> & AsyncDisposable>;

export declare function defineComponentResource<const Output extends string, Driver extends DocumentDriver, const Collections extends DocumentSchemas | undefined = undefined>(options: ComponentResourceOptions<Output> & {
    readonly documentDriver: Driver;
    readonly database: string;
    readonly collections?: Collections;
}): ComponentResource<Output> & DataResource<DocumentClient<Collections, Driver>>;

export declare function defineComponentResource<const Output extends string, Connection extends KeyValueConnection>(options: ComponentResourceOptions<Output> & {
    readonly keyValueDriver: KeyValueDriver<Connection>;
}): ComponentResource<Output> & DataResource<KeyValueClient<Connection>>;

export declare function defineComponentResource<const Output extends string>(options: ComponentResourceOptions<Output>): ComponentResource<Output>;

/**
 * When a component resource counts as ready: `tcp` (the default) or `http` on its `url` output, a
 * `probe` of the outputs, or nested `all`/`any` groups of them.
 */
export type ComponentReady = Ready<Extract<ReadyLeaf, {
    readonly type: 'tcp' | 'http' | 'probe';
}>>;

/** What `start` of a component entry receives. */
export interface ComponentEntryContext {
    /** Private writable directory of this instance, removed on release. */
    readonly directory: string;
    /** The resolved `inputs` of the declaration. */
    readonly inputs: Readonly<Record<string, string>>;
    /** Aborts when Tinfra asks the process to stop. */
    readonly signal: AbortSignal;
}

/** What `start` of a component entry returns. */
export interface ComponentEntryResult {
    /** Exactly the declared outputs. */
    readonly outputs: Readonly<Record<string, string>>;
    /** Runs on a graceful stop, after `signal` aborted. */
    stop?(): void | Promise<void>;
}

/** The options of {@link defineComponentResource}. */
export interface ComponentResourceOptions<Output extends string> extends Pick<ContainerResourceSpec<never, string>, 'relationalDriver' | 'keyValueDriver' | 'documentDriver' | 'isolation'>, DatabasePreparation {
    /** Technology name, used in errors and as progress text. */
    readonly name: string;
    /** What `defineComponent` returned, with a declaration or a pack descriptor. */
    readonly component: Component;
    /** Logical path in the manifest; defaults to the component's entry. */
    readonly entry?: string;
    /** Exactly what the entry must report. */
    readonly outputs: readonly Output[];
    /** Values delivered to the entry, never in its arguments or environment; refs are allowed. */
    readonly inputs?: Readonly<Record<string, Input>>;
    /** Defaults to `{ type: 'tcp' }`. */
    readonly ready?: ComponentReady;
    /** Directory of `components.lock`; defaults to the current directory. */
    readonly cwd?: string;
    /** Maximum time for acquisition and readiness, in milliseconds. */
    readonly startupTimeoutMs?: number;
}

/** What a component resource says about itself, without fetching or importing anything. */
export interface ComponentResourceConfig {
    readonly name: string;
    readonly component: Component;
    readonly entry: string;
    readonly ready: ComponentReady;
    readonly cwd: string;
}

/** A resource that runs a service from the component cache. */
export interface ComponentResource<Output extends string = string> extends Resource<Record<Output, string>, ComponentResourceConfig> {
}

/**
 * Creates an explicitly authorized N0 adapter for a borrowed running application.
 *
 * The consent callback receives the target, risks and effective limits before any browser starts.
 * JavaScript and browser traffic run normally and may cause effects or disclose data; no controls
 * are clicked, filled or submitted. Results omit URL credentials, query and fragment, but paths
 * and visible names can contain sensitive data. The application is never stopped.
 *
 * @param driver - Portable browser driver; both built-in drivers implement the same contract.
 * @param options - Target, bounds and explicit consent callback.
 * @returns An uncached discovery adapter; its evidence is observed, never authoritative.
 * @throws If the target, limits or consent callback are invalid. Discovery can also reject on
 * browser failure or cancellation through the resolver's signal.
 * @example
 * ```ts
 * const adapter = sourceAdapters.observeWeb(playwright(), {
 *   target: 'http://localhost:3000/',
 *   consent: (notice) => askForConsent(notice),
 * });
 * ```
 */
export declare function observeWebAdapter(driver: WebDriver, options: WebObservationOptions): WebDiscoveryAdapter;

export declare const runWebDriverConformance: typeof Suite.runWebDriverConformance;

/** One check of the conformance suite. */
export interface WebConformanceCheck {
    readonly name: string;
    /** Rejects with a message that names the rule the driver broke. */
    run(): Promise<void>;
}

/** One element, found when an action runs, not when the locator is made. */
export interface WebElement {
    click(options?: ElementOptions): Promise<void>;
    fill(value: string, options?: ElementOptions): Promise<void>;
    text(options?: ElementOptions): Promise<string>;
    /** Resolves when the element is on the page. */
    waitFor(options?: ElementOptions): Promise<void>;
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
    /** Passive capture of this page's exchanges. Absent: this driver cannot observe them. */
    readonly exchanges?: ExchangeCapture;
}

/** Whether the driver can collect each body direction within a strict bound. */
export interface BodyCapabilities {
    readonly request: boolean;
    readonly response: boolean;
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

/** The claim of one request: which bodies to collect, and where its outcome goes. */
export interface ExchangeSlot {
    readonly request: boolean;
    readonly response: boolean;
    complete(end: ExchangeEnd): void;
    /** The exchange failed, or what was asked of it cannot be proved. */
    fail(error: Error): void;
}

export interface ExchangeListener {
    /** Called at native request start; `undefined` leaves the request alone. */
    started(request: ExchangeRequest): ExchangeSlot | undefined;
    /** Capture can no longer be trusted: the page closed or crashed. */
    lost(error: Error): void;
}

export interface ExchangeLimits {
    /** Decompressed bytes of one body, enforced while it is collected. */
    readonly maxBodyBytes: number;
    /** Requests the observation expects. */
    readonly slots: number;
    /** Events kept for requests not yet known. */
    readonly maxPendingEvents: number;
    /** Bytes the browser may buffer for one slot. */
    readonly bufferBytes: number;
}

export interface ExchangeCapture {
    /** Directions this engine and transport can bound during collection. */
    readonly bodies: {
        readonly request: boolean;
        readonly response: boolean;
    };
    /** Starts capturing. Disposal stops it and releases what it holds. */
    arm(listener: ExchangeListener, limits: ExchangeLimits): Promise<AsyncDisposable>;
}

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

export declare function assembleHttpContract(input: {
    readonly sources: readonly {
        readonly file: string;
        readonly sha256: string;
    }[];
    readonly operations: readonly DiscoveredOperation[];
}): PortableHttpContract;

export interface DiscoveredOperation {
    readonly id: string;
    readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly path: string;
    readonly file: string;
    readonly pointer: string;
    readonly parameters: readonly DiscoveredParameter[];
    readonly body?: DiscoveredSchema;
    readonly responses: readonly (DiscoveredSchema & {
        readonly status: number;
    })[];
}

/** Check the invariants every portable HTTP operation must hold, whoever produced it. */
export declare function validateHttpOperations(operations: readonly PortableHttpOperation[], { strict }?: HttpOperationRules): void;

export interface SchemaBundle {
    readonly schema: {
        readonly $defs: Readonly<Record<string, JsonValue>>;
    };
    readonly names: ReadonlyMap<string, string>;
}

export declare const jsonSchemaCodec: {
    bundleSchemas: (schemas: readonly PortableSchema[]) => SchemaBundle;
    listKeys: Keywords;
    mapKeys: Keywords;
    scalarKeys: Keywords;
    schemaKeys: Keywords;
};

/** Validate an external portable web contract, rejecting unknown properties. */
export declare function decodeWebContract(value: unknown): WebContract;

export interface SourceAdapterConformanceOptions {
    /** An adapter of HTTP contracts. */
    readonly adapter: SourceAdapter<Parameters<typeof generateServiceContract>[1]>;
    /** A source the adapter supports. */
    readonly supported: SourceFixture;
    /**
     * Edits, by name, that change the contract of the supported source: each gets the directory
     * `supported` wrote. One that changes the configured `source` returns the new one.
     */
    readonly changes: Readonly<Record<string, (cwd: string) => Promise<unknown>>>;
    /** Sources, by name, that the adapter must refuse with a `SourceError` of its own kind. */
    readonly unsupported: Readonly<Record<string, SourceFixture>>;
}

/** One check of the port; `run` rejects when the adapter breaks it. */
export interface SourceAdapterConformanceCheck {
    readonly name: string;
    readonly run: () => Promise<void>;
}

/** The checks every source adapter must pass; run each one as a test of your runner. */
export declare function runSourceAdapterConformance(options: SourceAdapterConformanceOptions): readonly SourceAdapterConformanceCheck[];

/**
 * Opens the collections of a document database. With `collections`, their names are the only ones
 * there are, and each document is validated by the schema of its own.
 *
 * @param options - The `database`, the schemas, and a `signal` that cancels and closes.
 */
export declare function documentClient<D extends DocumentDriver, const C extends DocumentSchemas | undefined = undefined>(driver: D, outputs: Readonly<Record<string, string>>, options: {
    readonly database: string;
    readonly collections?: C;
    readonly signal: AbortSignal;
}): Promise<DocumentClient<C, D>>;

/** One check of the conformance suite. */
export interface DocumentConformanceCheck {
    readonly name: string;
    /** Rejects when the driver breaks the contract. */
    run(): Promise<void>;
}

/**
 * One open connection to a document database; disposing it closes the connection. Every document it stores or gives back holds in
 * `_id` the identity the database keeps it under, with its native type: a string never stands for an
 * identity of another type that is spelled the same.
 */
export interface DocumentConnection<Id = unknown> extends AsyncDisposable {
    /** Whether `value` is an identity this technology defines besides strings, numbers and booleans. */
    identifies(value: unknown): value is Id;
    /** An identity no stored document has, for a document that comes without one. */
    newIdentity(): Id;
    /**
     * The matches of a filter, at most `limit` when given, in ascending `_id` order when the driver is
     * `ordered`. A field matches only an equal value: an array that holds it does not.
     */
    find(collection: string, filter: DocumentFilter<Id>, limit: number | undefined): Promise<readonly Document[]>;
    count(collection: string, filter: DocumentFilter<Id>): Promise<number>;
    /** Stores a document that has its `_id`, and gives it back as the database holds it. */
    insert(collection: string, document: Document): Promise<Document>;
    /**
     * `document` as a later read would give it back, without writing it: a new value that shares
     * nothing with the one given. Implement it when the database gives some values back in another
     * form: the client then writes nothing that the schema would refuse to read.
     */
    stored?(document: Document): Document;
}

/**
 * How Tinfra talks to one document database: a technology is a value that implements this port, so
 * a driver can live outside this repository. `identity` gives clients `get` and `ordered` gives them
 * `first`; a driver that cannot keep the promise says `false`.
 */
export interface DocumentDriver<Id = unknown, Identity extends boolean = boolean, Ordered extends boolean = boolean> {
    /** A filter on `_id` matches only the document stored under exactly that value and type. */
    readonly identity: Identity;
    /** `find` gives one total order by `_id`. */
    readonly ordered: Ordered;
    connect(outputs: Readonly<Record<string, string>>, options: {
        readonly database: string;
        readonly signal: AbortSignal;
    }): Promise<DocumentConnection<Id>>;
}

/** One check of the conformance suite. */
export interface KeyValueConformanceCheck {
    readonly name: string;
    /** Rejects when the driver breaks the contract. */
    run(): Promise<void>;
}

/**
 * Opens typed access to a key-value store through its driver.
 *
 * @param driver - The technology of the store.
 * @param outputs - The outputs of the acquired resource, such as `url`.
 * @param options - `signal` is the owner's: aborting it closes the client and everything it opened,
 * and what was waiting rejects with its reason.
 * @returns A connected client that offers what the driver can do; disposing it closes the connection.
 * @throws If the driver cannot connect; the message is the driver's.
 * @remarks Keys, values, patterns, limits, database numbers and lifetimes are checked here, before
 * the driver is called.
 */
export declare function keyValueClient<C extends KeyValueConnection>(driver: KeyValueDriver<C>, outputs: Readonly<Record<string, string>>, options?: {
    readonly signal?: AbortSignal;
}): Promise<KeyValueClient<C>>;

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
 * How Tinfra talks to one key-value store. A technology is a value that implements this port; the
 * client imports no technology, so a driver can live outside this repository.
 *
 * @typeParam C - The connection it opens. The optional commands it declares as present are the ones
 * the client offers in its type.
 */
export interface KeyValueDriver<C extends KeyValueConnection = KeyValueConnection> {
    /**
     * Opens a connection to a running store.
     *
     * @param outputs - The outputs of the acquired resource, such as `url`.
     * @param options - `signal` aborts the connection attempt.
     * @returns The connection; the caller disposes it.
     * @throws With a message that never includes the connection URL or credentials.
     */
    connect(outputs: Readonly<Record<string, string>>, options: {
        readonly signal: AbortSignal;
    }): Promise<C>;
}

/**
 * Turns the spec of a technology into the driver the client uses.
 *
 * @typeParam Conn - The native connection of the technology.
 * @param spec - What the technology provides. Its `select`, and `publish` with `channels` and
 * `subscribe`, decide what the client of the driver offers.
 * @returns A driver whose connections delegate to the spec and close once.
 */
export declare function defineKeyValueDriver<Conn>(spec: KeyValueDriverSpec<Conn> & SpecWithSelect<Conn> & SpecWithPubsub<Conn>): KeyValueDriver<Numbered & Publishing>;

export declare function defineKeyValueDriver<Conn>(spec: KeyValueDriverSpec<Conn> & SpecWithPubsub<Conn>): KeyValueDriver<Publishing>;

export declare function defineKeyValueDriver<Conn>(spec: KeyValueDriverSpec<Conn> & SpecWithSelect<Conn>): KeyValueDriver<Numbered>;

export declare function defineKeyValueDriver<Conn>(spec: KeyValueDriverSpec<Conn>): KeyValueDriver;

/**
 * Everything one key-value technology provides. Tinfra validates keys and options, closes each
 * connection once and owns cancellation and lifecycle, so a technology is a value of this shape and
 * nothing else.
 *
 * @typeParam Conn - The native connection of the technology.
 * @remarks `signal` is only given to `connect`: cancelling an operation in flight is done by
 * closing the connection, which every operation must therefore tolerate.
 */
export interface KeyValueDriverSpec<Conn> {
    /** Stable lowercase name of the technology, used in messages. */
    readonly name: string;
    /**
     * Opens a native connection.
     *
     * @throws With a message that never includes the connection URL or credentials.
     */
    connect(outputs: Readonly<Record<string, string>>, options: {
        readonly signal: AbortSignal;
    }): Promise<Conn>;
    /** Closes a connection once; Tinfra never calls it twice. */
    close(connection: Conn): Promise<void>;
    /** The value of a key, or `undefined`. */
    get(connection: Conn, key: string): Promise<string | undefined>;
    /** Stores a value, replacing the previous one and its lifetime. */
    set(connection: Conn, key: string, value: string, options: SetOptions): Promise<void>;
    /** Removes a key; `true` when it existed. */
    delete(connection: Conn, key: string): Promise<boolean>;
    /** Whether a key exists. */
    exists(connection: Conn, key: string): Promise<boolean>;
    /** The keys matching a glob pattern: every one, or the first `limit` when given. */
    scan(connection: Conn, pattern: string, limit?: number): Promise<readonly string[]>;
    /** The milliseconds left of a key; `-1` when it has no lifetime and `-2` when it does not exist. */
    ttl(connection: Conn, key: string): Promise<number>;
    /** Switches the connection to a numbered logical database. Omit when the technology has none. */
    select?: (connection: Conn, database: number) => Promise<void>;
    /** Publishes a message; the number of subscribers that received it. Omit when the technology has no publish/subscribe. */
    publish?: (connection: Conn, channel: string, message: string) => Promise<number>;
    /** The active channels that match a glob pattern. Omit when the technology has no publish/subscribe. */
    channels?: (connection: Conn, pattern: string) => Promise<readonly string[]>;
    /**
     * Subscribes to channels or glob patterns on a connection of its own (a subscriber cannot run
     * other commands) and calls `onMessage` for each message; resolves once the store confirms.
     * Call `onFailure` if that connection is lost, and do not subscribe again: messages published
     * meanwhile are gone. Omit when the technology has no publish/subscribe.
     *
     * @returns `close` releases the subscriber's connection; Tinfra calls it once.
     */
    subscribe?: (connection: Conn, channels: readonly string[], onMessage: (message: ChannelMessage) => void, onFailure: (error: Error) => void) => Promise<{
        readonly close: () => Promise<void>;
    }>;
}

export declare const runDocumentDriverConformance: typeof Documents.runDocumentDriverConformance;

export declare const runKeyValueDriverConformance: typeof KeyValue.runKeyValueDriverConformance;

export declare const runRelationalDriverConformance: typeof Relational.runRelationalDriverConformance;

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
}

/** One check of the conformance suite. */
export interface RelationalConformanceCheck {
    readonly name: string;
    /** Rejects when the driver breaks the contract. */
    run(): Promise<void>;
}

/**
 * Rows of one table, in the order the statement asks for. A statement is data, not SQL: the client
 * has already checked the table, the columns and the values against the generated schema.
 */
export interface SelectStatement {
    readonly table: string;
    /** Columns that must equal a value; `null` matches `NULL`. Never holds `undefined`. */
    readonly where: Readonly<Record<string, unknown>>;
    /** Columns to order by, ascending; empty for no particular order. */
    readonly orderBy: readonly string[];
    readonly limit?: number;
}

/** How many rows of one table match. */
export interface CountStatement {
    readonly table: string;
    /** Same meaning as in {@link SelectStatement}. */
    readonly where: Readonly<Record<string, unknown>>;
}

/** One row to store; the database fills every column that `values` leaves out. */
export interface InsertStatement {
    readonly table: string;
    /** Column and value; never holds `undefined`. May be empty: the row is made of defaults. */
    readonly values: Readonly<Record<string, unknown>>;
}

/** One open connection to a database; disposing it closes the connection. */
export interface RelationalConnection extends AsyncDisposable {
    /**
     * Reads the tables, columns and primary keys of the database.
     *
     * @returns The schema as the database declares it.
     */
    catalog(): Promise<DatabaseSchema>;
    /**
     * Reads rows. Values always travel as parameters, never inside the text of a query.
     *
     * @param statement - What to read; the client has already checked it against the schema.
     * @returns The matching rows.
     */
    select(statement: SelectStatement): Promise<readonly unknown[]>;
    /**
     * Counts rows.
     *
     * @param statement - What to count; the client has already checked it against the schema.
     * @returns How many rows match.
     */
    count(statement: CountStatement): Promise<number>;
    /**
     * Stores one row.
     *
     * @param statement - What to store; the client has already checked it against the schema.
     * @returns The row as the database stored it, generated values included.
     */
    insert(statement: InsertStatement): Promise<unknown>;
}

/**
 * How Tinfra talks to one database technology. A technology is a value that implements this port; the
 * client and introspection import no technology, so a driver can live outside this repository.
 */
export interface RelationalDriver {
    /**
     * Opens a connection to a running database.
     *
     * @param outputs - The outputs of the acquired resource, such as `url`.
     * @param options - `signal` aborts the connection attempt.
     * @returns The connection; the caller disposes it.
     * @throws With a message that never includes the connection URL or credentials.
     */
    connect(outputs: Readonly<Record<string, string>>, options: {
        readonly signal: AbortSignal;
    }): Promise<RelationalConnection>;
}

/**
 * The {@link SchemaSource} of a resource whose database is reached through `driver`: reads its
 * catalog.
 *
 * @param driver - The technology of the database.
 * @returns A schema source for `Resource.schema`.
 */
export declare function relationalSchemaSource(driver: RelationalDriver): SchemaSource;

/**
 * Turns the spec of a technology into the driver the client uses.
 *
 * @typeParam Conn - The native connection of the technology.
 * @param spec - What the technology provides.
 * @returns A driver whose connections build statements from the dialect and close once.
 * @remarks A broken integrity rule fails with a {@link ConstraintViolation}; every other failure
 * keeps the message of the technology.
 */
export declare function defineRelationalDriver<Conn>(spec: RelationalDriverSpec<Conn>): RelationalDriver;

/** How one SQL technology writes the parts of a statement that differ between technologies. */
export interface Dialect {
    /** Quotes an identifier (a table or column name). */
    readonly quote: (name: string) => string;
    /** Writes the placeholder of the parameter at `position`, counting from 1 (`$1`, `?`, `:1`). */
    readonly placeholder: (position: number) => string;
}

/** What a driver recognizes in a native error that reports a broken integrity rule. */
export interface ConstraintInfo {
    readonly kind: ConstraintKind;
    /** The column involved, when the database says which. */
    readonly column?: string;
}

/**
 * What a technology provides to give each test its private database. Tinfra owns the rest of the
 * lifecycle: names, the migrated template, one copy per scope and the final sweep.
 */
export interface IsolationSpec<Conn> {
    /** The URL of the maintenance database of the same server and credentials. */
    adminUrl(url: string): string;
    /** The URL of another database of the same server and credentials. */
    databaseUrl(url: string, name: string): string;
    /**
     * Refuses a server that cannot isolate databases.
     *
     * @throws A `TinfraError` with code `isolation_unsupported` and a message without credentials.
     */
    check(admin: Conn): Promise<void>;
    /** Creates an empty database that nobody else uses. */
    createTemplate(admin: Conn, name: string): Promise<void>;
    /** Creates `to` as a copy of `from`. */
    copy(admin: Conn, from: string, to: string): Promise<void>;
    /** Drops a database, closing whatever is connected to it; no error when it does not exist. */
    drop(admin: Conn, name: string): Promise<void>;
    /** The names of every database that starts with `prefix`. */
    list(admin: Conn, prefix: string): Promise<readonly string[]>;
}

/**
 * Everything one SQL technology provides. Tinfra builds the statements from the dialect, checks them
 * against the schema, and owns cancellation and lifecycle, so a technology is a value of this
 * shape and nothing else.
 *
 * @typeParam Conn - The native connection of the technology.
 * @remarks `signal` is only given to `connect`: cancelling an operation in flight is done by
 * closing the connection, which every operation must therefore tolerate.
 */
export interface RelationalDriverSpec<Conn> {
    /** Stable lowercase name of the technology, used in messages. */
    readonly name: string;
    readonly dialect: Dialect;
    /**
     * Opens a native connection.
     *
     * @throws With a message that never includes the connection URL or credentials.
     */
    connect(outputs: Readonly<Record<string, string>>, options: {
        readonly signal: AbortSignal;
    }): Promise<Conn>;
    /** Closes a connection once; Tinfra never calls it twice. */
    close(connection: Conn): Promise<void>;
    /** Runs a query and returns its rows (those of `RETURNING` included). */
    query(connection: Conn, query: SqlQuery): Promise<readonly unknown[]>;
    /**
     * Stores one row and returns it as stored. Only for a technology whose `INSERT` cannot return the
     * row (no `RETURNING`): Tinfra otherwise builds `INSERT ... RETURNING *` from the dialect.
     */
    readonly insert?: (connection: Conn, statement: InsertStatement) => Promise<unknown>;
    /** Reads tables, columns and primary keys as the database declares them. */
    catalog(connection: Conn): Promise<DatabaseSchema>;
    /** Recognizes a native error that reports a broken integrity rule. */
    constraint?(error: unknown): ConstraintInfo | undefined;
    readonly isolation?: IsolationSpec<Conn>;
}

/** The optional SQL capability of a relational driver. */
export interface SqlDriver<Rows extends SqlRows = SqlRows> extends RelationalDriver {
    readonly sqlRows: Rows;
    connect(outputs: Readonly<Record<string, string>>, options: {
        readonly signal: AbortSignal;
    }): Promise<SqlConnection>;
}

/**
 * Opens a database: the table helpers of its generated schema and, when the driver proves the
 * capability, the `sql` tag, over one connection. Without a schema there are no table helpers.
 *
 * @param options - `signal` cancels what is in flight and closes the connection.
 */
export declare function relationalClient<D extends RelationalDriver, const S extends DatabaseSchema>(driver: D, outputs: Readonly<Record<string, string>>, options: {
    readonly schema: S;
    readonly signal: AbortSignal;
}): Promise<Tables<S> & SqlMember<D> & AsyncDisposable>;

export declare function relationalClient<D extends RelationalDriver>(driver: D, outputs: Readonly<Record<string, string>>, options: {
    readonly signal: AbortSignal;
}): Promise<SqlMember<D> & AsyncDisposable>;

export interface ClientFactory<Client, View = Client> {
    (outputs: Readonly<Record<string, string>>, context: {
        /** The name of the binding, with the prefix of `include`. */
        readonly binding: string;
        readonly signal: AbortSignal;
        readonly outputRoot: string;
        readonly outputProject?: string;
    }): Promise<Client>;
    /**
     * Gives each consumer its own view of the client, which is made once: every test that uses the
     * binding receives what this returns, as do a direct session and a script, once for their life.
     * `signal` aborts when that consumer ends, fails, times out or is cancelled; calls pending
     * through the view should then end as cancelled. A view that is `AsyncDisposable`, and is not
     * the client itself, is disposed before the client. Factories of longer-lived values receive
     * the client.
     */
    scoped?(client: Client, context: {
        readonly signal: AbortSignal;
    }): View | Promise<View>;
}

export declare const runRunnerConformance: typeof Suite.runRunnerConformance;

/** Declares one test in a runner: its name, the runner's own options and its body, called with what the runner knows. */
export type RunnerTest<O extends object> = (name: string, options: O, fn: (context?: {
    readonly signal?: AbortSignal;
}) => unknown) => unknown;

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

/** One check of `conformance.runner`. */
export interface RunnerConformanceCheck {
    readonly name: string;
    /** Rejects when the adapter breaks the port. */
    run(): Promise<void>;
}

/** What `conformance.runner` needs to know to run your {@link Runner}. */
export interface RunnerConformanceOptions {
    /** The adapter as a test file imports it: `import { <name> } from '<from>'`. */
    readonly adapter: {
        readonly from: string;
        readonly name: string;
    };
    /**
     * Runs your runner over `files`, which are in the directory `cwd`, until it ends. When there is a
     * `connection`, hand it to the test processes as your launcher does, so that `Runner.connection`
     * returns it. Stop the runner when `signal` aborts.
     *
     * @returns Whether the runner reports success.
     */
    run(test: {
        readonly cwd: string;
        readonly files: readonly string[];
        readonly connection?: string;
        readonly signal: AbortSignal;
    }): Promise<boolean>;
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

export declare const runContainerConformance: typeof Suite.runContainerConformance;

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

/** One check of the conformance suite. */
export interface ContainerConformanceCheck {
    readonly name: string;
    /** Rejects when the runtime breaks the contract. */
    run(): Promise<void>;
}

/**
 * A container runtime that a project registers as the `containers` capability.
 *
 * It is still a {@link ContainerRuntime}, so it can also be used directly.
 */
export type ContainerPlugin = ContainerRuntime & {
    readonly capability: 'containers';
};

/** What a resource that can isolate itself receives when it prepares for a session. */
export interface IsolationContext {
    /** Unique id of this session; prefix whatever is created with it, so leftovers can be found. */
    readonly session: string;
    readonly signal: AbortSignal;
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

/** Opens a data client on the outputs of a running resource; `signal` cancels it and closes it. */
export type DataClient<Client> = (outputs: Readonly<Record<string, string>>, context: {
    readonly signal: AbortSignal;
}) => Promise<Client>;

/** A resource whose tests get a `client` without the binding asking for one. */
export interface DataResource<Client> {
    readonly dataClient: DataClient<Client>;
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

/**
 * Creates a typed stand-in for the resource that is, or will be, bound under `binding`.
 *
 * @typeParam O - The outputs the bound resource exposes; checked by {@link ref}.
 * @param binding - The key in the environment.
 * @returns A handle to pass to {@link ref}. It carries no runtime state.
 * @example
 * ```ts
 * const db = handle<{ url: string }>('db');
 * service({ command: ['./api'], env: { DATABASE_URL: ref(db, 'url') }, ready: { type: 'http', path: '/health' } });
 * ```
 */
export declare function handle<O extends Record<string, string>>(binding: string): Handle<O>;

/**
 * Gives each test or test file its own database, copied from a template that is prepared once per
 * session and binding; see `Resource.isolation`. The `migrate` of the resource runs on that
 * template, before anything copies it.
 *
 * @typeParam Conn - The native connection of the technology.
 * @param spec - The technology; its `isolation` provides the four operations that differ.
 * @returns The isolation port of a resource.
 * @remarks Every database it creates starts with `tinfra_<session>_`, so everything left behind by a
 * worker that died is dropped when the session ends. It never drops a database it did not create
 * and its messages never include the connection URL.
 */
export declare function relationalIsolation<Conn>(spec: IsolatingSpec<Conn>): Isolation;

export declare function defineSourceAdapter<TOptions, TContract>(definition: SourceAdapterDefinition<TOptions, TContract>): SourceAdapter<TContract>;

/** Explicit frontend planning capability, independent of process lifecycle. */
export interface FrontendAdapter {
    readonly id: string;
    readonly planStart: (input: {
        readonly projectRoot: string;
        readonly evidence: FrontendEvidence;
        readonly manager: FrontendManager;
        readonly script: string;
        /** Application port explicitly confirmed by the caller when inspection cannot prove it. */
        readonly fixedPort?: number;
    }) => StartPlanResult;
}

export interface SourceContext {
    /** Directory of the Tinfra configuration; relative paths in a source resolve against it. */
    readonly cwd: string;
    readonly signal: AbortSignal;
}

/**
 * A framework or format that can turn a configured source into a contract.
 * `source` is the raw `source` object of a service in the configuration, `kind` included.
 */
export interface SourceAdapter<TContract> {
    readonly kind: string;
    /** Changing the version invalidates every cached discovery of this adapter. */
    readonly version: string;
    /** Optional generation dependencies by stable generator identity (for example `source:api`). */
    readonly dependsOn?: readonly string[];
    readonly discover: (source: unknown, context: SourceContext) => Promise<ImportResult<TContract>>;
    /**
     * Digest of everything the discovery result depends on (sources, toolchain, adapter code).
     * Returns `undefined` when the inputs cannot be fingerprinted safely, which disables caching.
     */
    readonly fingerprint: (source: unknown, context: SourceContext) => Promise<string | undefined>;
}

export interface SourceAdapterDefinition<TOptions, TContract> {
    readonly kind: string;
    readonly version: string;
    /** Optional generation dependencies by stable generator identity (for example `source:api`). */
    readonly dependsOn?: readonly string[];
    /** Validates and normalises the raw source; throws with an actionable message. */
    readonly decode: (source: unknown) => TOptions;
    readonly discover: (options: TOptions, context: SourceContext) => Promise<ImportResult<TContract>>;
    readonly fingerprint: (options: TOptions, context: SourceContext) => Promise<string | undefined>;
}

/** Bounded project access compatible with Kit's ProjectFiles value. */
export interface ProjectFilesPort {
    /** Listed project-relative paths using `/` separators. */
    readonly paths: readonly string[];
    /** Omitted or truncated paths, with the reason they were omitted. */
    skipped(): readonly string[];
    /** Text for a listed path only, or undefined when unavailable. */
    read(path: string): Promise<string | undefined>;
    /** Read one complete installed package manifest within the provider's bounds, or undefined. */
    readInstalledManifest?(packageName: string): Promise<string | undefined>;
}

/**
 * Optional bounded local-project access. When supplied, detectors must read only through this port.
 */
export interface WebDiscoveryContext {
    readonly cwd: string;
    readonly signal: AbortSignal;
    readonly files?: ProjectFilesPort;
}

export interface WebDiscoveryAdapter {
    /** Stable adapter identity, unique within a resolver call. */
    readonly id: string;
    readonly level: WebDiscoveryLevel;
    /** A non-match never invokes discovery or fingerprinting. */
    readonly detect: (context: WebDiscoveryContext) => Promise<{
        readonly matched: boolean;
        readonly diagnostics: readonly WebDiscoveryDiagnostic[];
    }>;
    readonly discover: (context: WebDiscoveryContext) => Promise<{
        readonly evidence: readonly WebEvidence[];
        readonly diagnostics: readonly WebDiscoveryDiagnostic[];
    }>;
    /** Complete N1 digest including detection inputs and adapter version; absent disables caching. */
    readonly fingerprint?: (context: WebDiscoveryContext) => Promise<string | undefined>;
}

export declare function sha256(value: string | Uint8Array): string;

export declare function treeDigest(path: string, options?: {
    readonly sourceFilter?: RegExp;
    readonly inspectSource?: (name: string, text: string) => void;
}): Promise<string>;

export interface ContractImporter<TOptions, TResult> {
    readonly id: string;
    readonly version: string;
    readonly sourceFormat: string;
    readonly requiredCapabilities: readonly string[];
    readonly load: (options: TOptions) => TResult;
}

export interface RoutePattern {
    readonly params: readonly string[];
    readonly template: string;
}

export declare function parseRoutePattern(pattern: string, options?: {
    readonly trailingSlash?: boolean;
}): RoutePattern | undefined;

export declare function validateSelections(selections: readonly OperationSelection[]): string | undefined;

export declare const expressSourceAdapter: SourceAdapter<PortableHttpContract>;

export declare const fastifySourceAdapter: SourceAdapter<PortableHttpContract>;

/** Static evidence for the verified Next.js App Router subset. */
export declare function nextAppRouter(): WebDiscoveryAdapter & FrontendAdapter;

export declare function reactRouterFramework(): WebDiscoveryAdapter & FrontendAdapter;

export declare const fiberSourceAdapter: import("../../index.js").SourceAdapter<PortableHttpContract>;

export declare const ginSourceAdapter: import("../../index.js").SourceAdapter<PortableHttpContract>;
````

## Referenced, not exported

````text
/**
 * Generate the public contract module of a bound service: an ES module that exports `contract`,
 * ready for `http.client` and `http.bind`, and its declarations.
 *
 * @param name - Binding name used in the generated header and errors.
 * @param contract - Discovered portable HTTP contract.
 * @returns The text of `<name>.mjs` and of `<name>.d.mts`.
 * @throws If the contract cannot be represented by a generated client.
 * @example
 * ```ts
 * const { module, declarations } = await generateServiceContract('api', portableContract);
 * ```
 */
export declare function generateServiceContract(name: string, contract: PortableHttpContract): Promise<{
    readonly module: string;
    readonly declarations: string;
}>;

/** What the source under test must serve. */
export interface ComponentSourceConformanceOptions {
    readonly artifact: ComponentArtifact;
    /** The exact content of `artifact`. */
    readonly bytes: Uint8Array;
    /** An artifact the source does not have. */
    readonly missing: ComponentArtifact;
    /** Handed to the source; default: the working directory. */
    readonly cwd?: string;
}

/** The packed component under test and how to run it. */
export interface ComponentConformanceOptions {
    /** The descriptor written by `components.pack`; the archive is read from beside it. */
    readonly descriptor: string;
    /** Executable of each runtime; default: the one named so in `PATH`. */
    readonly runtimes?: Partial<Record<ComponentRuntime, string>>;
    /** Bound of one load; default 30000. */
    readonly timeoutMs?: number;
}

/** The checks every packed component passes; each load runs the component's code. */
export declare const runComponentConformance: (options: ComponentConformanceOptions) => readonly ComponentConformanceCheck[];

/** The checks every `ComponentSource` passes. */
export declare const runComponentSourceConformance: (source: ComponentSource, options: ComponentSourceConformanceOptions) => readonly ComponentConformanceCheck[];

/** Exact content inside a source; for `localFiles` a relative file path. */
export interface ComponentArtifact {
    readonly name: string;
}

export interface ComponentFile {
    readonly path: string;
    /** Artifact name in the source; defaults to `path`. */
    readonly from?: string;
}

export interface ComponentPackage {
    readonly name: string;
    readonly version: string;
    readonly license: string;
    /** Logical paths of the bundled third-party notices. */
    readonly notices: readonly string[];
}

export interface HttpArtifactsOptions {
    readonly headers?: Readonly<Record<string, string>>;
    /** Other origins a redirect may lead to; they never receive `headers`. */
    readonly redirects?: readonly string[];
}

export interface NpmRegistryOptions {
    /** Pinned `dist.integrity` per exact version: `{ 'pkg@1.2.3': 'sha512-…' }`. */
    readonly integrity: Readonly<Record<string, string>>;
    readonly registry?: string | URL;
    readonly headers?: Readonly<Record<string, string>>;
}

/**
 * The MongoDB identity. Its own name, so that a project that emits declarations can write it without
 * depending on `bson`: strict package layouts do not let it name a dependency of Tinfra.
 */
export interface ObjectId extends BsonObjectId {
}

/** The one endpoint of a container resource; its default value is the `url` output. */
export type Listener<Protocol extends string> = Readonly<Record<'url', {
    readonly protocol: Protocol;
    readonly port: number;
    readonly hostPort?: number;
}>>;

export type Derived = keyof typeof derived;

type Described<Extra extends string, Protocol extends string> = Omit<ReturnType<typeof container<Extra | Derived, Listener<Protocol>>>, 'isolation'>;

/** A spec as written, to read what it declares; a member its contract lacks stays an error. */
export type Written<Spec, Contract> = Spec & Readonly<Record<Exclude<keyof Spec, keyof Contract>, never>>;

/** Whether it isolates, as far as the spec's type tells; a loose spec is checked at planning. */
export type IsolationFact<Spec> = unknown extends Spec ? {
    readonly isolation?: Isolation;
} : Spec extends {
    readonly isolation: object;
} ? {
    readonly isolation: Isolation;
} : 'isolation' extends keyof Spec ? {
    readonly isolation?: Isolation;
} : {
    readonly isolation?: never;
};

/**
 * What the `container` option of a container resource can change; what the user passes wins over
 * the defaults of the technology.
 *
 * @remarks Only `ready.timeoutMs` of the readiness can be changed: the probe itself belongs to the
 * technology. There is no `network`: a fixed probe on the host network could answer for a server of
 * the host.
 */
export interface ContainerOverrides extends Pick<ContainerOptions, 'pull' | 'env' | 'command' | 'mounts' | 'capAdd' | 'capDrop' | 'stopTimeoutMs'> {
    /** Image to run instead of the default one. */
    readonly image?: string;
    /** Port the server listens on inside the image, when it is not the default one. */
    readonly port?: number;
    /**
     * Host port to publish `port` on. By default a free one is chosen, which is what lets sessions
     * run in parallel; a fixed port collides when two sessions start at once.
     */
    readonly hostPort?: number;
    /** Longer or shorter wait for the server to become ready. */
    readonly ready?: {
        readonly timeoutMs?: number;
    };
}

/**
 * What a technology contributes to its container: environment, command, readiness, outputs and how
 * its database is prepared. A new database on every container is `data: 'new'`; a writable bind of
 * the user takes that back.
 */
export interface ContainerBuild<Extra extends string> extends DatabasePreparation {
    readonly env?: Readonly<Record<string, string>>;
    readonly command?: readonly string[];
    /** The command carries what the outputs promise, such as a password: it cannot be replaced. */
    readonly commandRequired?: true;
    /** Mandatory: a resource is never handed to a test before it answers. */
    readonly ready: Ready;
    /** One function per derived output, from the published address. */
    readonly expose: Readonly<Record<Extra, (address: Address) => string>>;
}

/**
 * The outputs every specialized resource derives from its published address, next to its own; a
 * technology cannot declare them.
 */
export declare const derived: {
    host: (address: Address) => string;
    port: (address: Address) => string;
    address: (address: Address) => string;
};

/** The component resource under test. */
export interface ComponentResourceConformanceOptions {
    /** A declaration of the resource, as a project would bind it. */
    readonly resource: () => ComponentResource;
    /** Values of the `inputs` that are references; literal inputs are used as declared. */
    readonly inputs?: Readonly<Record<string, string>>;
    /**
     * A command that exits 0 only when the instance with these outputs answers; by default the
     * suite connects to the `url` output. Required without one.
     */
    readonly command?: (outputs: Readonly<Record<string, string>>) => readonly [string, ...string[]];
    /** Bound of one start, command and release; default 30000. */
    readonly timeoutMs?: number;
}

/**
 * The checks every component resource must pass. They fetch the component unless it is cached and
 * run its code.
 *
 * @param options - The resource under test and how to reach an instance of it.
 * @returns Checks to run one by one from your test runner.
 * @example
 * ```ts
 * for (const check of conformance.componentResource({ resource: () => queue }))
 *   it(check.name, () => check.run());
 * ```
 */
export declare function runComponentResourceConformance(options: ComponentResourceConformanceOptions): readonly ComponentResourceConformanceCheck[];

/** Limits on an explicitly authorized observation. All values are safe integers; depth may be zero. */
export interface WebObservationLimits {
    /** Maximum attempted page navigations; defaults to 25. */
    readonly pages?: number;
    /** Maximum link depth from the target; defaults to 2. */
    readonly depth?: number;
    /** Maximum observation time in milliseconds, including browser launch; defaults to 30000. */
    readonly timeMs?: number;
    /** Maximum semantic elements per page; defaults to 200. */
    readonly elements?: number;
    /** Maximum links per page; defaults to 100. */
    readonly links?: number;
}

/** Disclosure shown to the consent callback before browser launch and returned in diagnostics. */
export interface WebObservationNotice {
    /** Target without URL credentials, query parameters, or fragment. */
    readonly target: string;
    /** Effective limits after applying defaults. */
    readonly limits: Required<WebObservationLimits>;
    /** Browser side effects and privacy risks, including limits on redaction. */
    readonly risks: string;
    /** What can be missed and how links and redirects are handled. */
    readonly coverage: string;
}

/** Configuration for a borrowed application that is already running. */
export interface WebObservationOptions {
    /** Absolute HTTP(S) URL without credentials; query and fragment remain in navigation. */
    readonly target: string;
    /** Per-observation bounds; omitted values use their documented defaults. */
    readonly limits?: WebObservationLimits;
    /** Returns true when text contains a protected value and must not enter discovery output. */
    readonly containsProtected?: (text: string) => boolean;
    /** Called before launch with the notice; only an explicit `true` grants observation. */
    readonly consent: (notice: WebObservationNotice) => boolean | Promise<boolean>;
}

/** Optional inputs that switch on the checks that need them; without one the check is not listed. */
export interface WebConformanceOptions {
    /** Makes the page perform one request the driver reports, for example by navigating to a fixture. */
    readonly exercise?: (page: WebPage) => Promise<void>;
    /** Enables real-page navigation, semantic locator and observation checks. */
    readonly fixture?: WebConformanceFixture;
    /** How many browsers, contexts or processes the driver still holds open. */
    readonly openResources?: () => number | Promise<number>;
    /** How long the checks wait for events to end; defaults to 5000. */
    readonly timeoutMs?: number;
}

/**
 * The checks every {@link WebDriver} must pass: idempotent close, events that end with their
 * context, launches that reject once aborted, and, when the options allow it, events that stay in
 * their context and nothing left open after an aborted launch. With a fixture, a driver whose pages
 * declare `exchanges` must also report each exchange once, collect only the declared bodies, refuse
 * one over the limit and deliver nothing once disposed.
 *
 * @param driver - The driver under test.
 * @param options - What switches on the checks that need a page or a resource count.
 * @returns Checks to run one by one from your test runner; each rejects naming the rule it broke.
 * @remarks The fixture enables real-page checks; it is optional for browser-free drivers.
 * @example
 * ```ts
 * for (const check of conformance.web(driver)) it(check.name, () => check.run());
 * ```
 */
export declare function runWebDriverConformance(driver: WebDriver, options?: WebConformanceOptions): readonly WebConformanceCheck[];

/**
 * URL of a page containing a "Name" labelled input, a "Send request" button,
 * a `result` test id and "Ready" text. Clicking the button sends a GET to
 * `/api/conformance` and changes the result text to the input's value.
 *
 * A driver whose pages declare `exchanges` also needs that GET answered 200 with the body
 * `tinfra response` and, if it declares request bodies, a "Send body" button that POSTs
 * `tinfra request` there.
 */
export interface WebConformanceFixture {
    readonly url: string;
    /**
     * Holds the replies to that GET until the returned release is called. Needed by a driver whose
     * pages declare `exchanges`.
     */
    readonly hold?: () => () => void;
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

/** Bounded raw facts from one page. URLs and names may contain sensitive data. */
export interface WebPageFacts {
    /** Conservatively identified roles and names; unsupported semantics are omitted. */
    readonly elements: readonly {
        readonly role: string;
        readonly name: string;
        /** Set when the node is a text input or a textarea, editable or not. */
        readonly control?: 'textInput';
    }[];
    /** Test identifiers with their associated semantic fact, when one was available. */
    readonly testIds?: readonly {
        readonly id: string;
        readonly role?: string;
        readonly name?: string;
        readonly control?: 'textInput';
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

/** Body collection requested for a context; omitted means no bodies are collected. */
export interface WebContextOptions {
    readonly bodies?: {
        readonly maxBytes: number;
    };
}

/** What a driver may be asked to launch; it rejects what it does not support. */
export interface LaunchOptions {
    readonly browser?: 'chromium' | 'firefox' | 'webkit';
    readonly headless?: boolean;
}

/** How a response reached the page. `unknown` means the browser did not prove any of the rest. */
export type ExchangeSource = 'network' | 'cache' | 'revalidated' | 'service-worker' | 'unknown';

/** A request, at the moment the browser starts it. A redirect starts one per hop. */
export interface ExchangeRequest {
    readonly method: string;
    readonly url: string;
    readonly headers: Headers;
}

/** A finished exchange. A body is present exactly when its slot asked for it. */
export interface ExchangeEnd {
    readonly status: number;
    readonly source: ExchangeSource;
    readonly requestContentType?: string;
    readonly responseContentType?: string;
    /** Complete and decompressed, within the armed limit. */
    readonly requestBody?: Uint8Array;
    readonly responseBody?: Uint8Array;
}

/** Header names and values as the browser reported them. */
export type Headers = Readonly<Record<string, string>>;

/** What kind of request the browser made. */
export type ResourceKind = 'fetch' | 'xhr' | 'document' | 'other';

export interface DiscoveredSchema {
    readonly file: string;
    readonly pointer: string;
    readonly schema: JsonValue;
}

export interface DiscoveredParameter extends DiscoveredSchema {
    readonly name: string;
    readonly in: 'path' | 'query' | 'header';
    readonly required: boolean;
    readonly style?: 'form';
    readonly explode?: true;
}

export interface HttpOperationRules {
    /**
     * ADR 0006 rules (default): response statuses 200 to 599 and no request body on DELETE.
     * `false` accepts what importers may emit: statuses 100 to 599 and DELETE bodies.
     */
    readonly strict?: boolean;
}

export interface PortableHttpParameter {
    readonly name: string;
    readonly in: 'path' | 'query' | 'header';
    readonly required: boolean;
    readonly schema: string;
    readonly style?: 'form';
    readonly explode?: true;
}

export interface PortableHttpResponse {
    readonly status: number;
    readonly schema?: string;
}

export interface PortableHttpOperation {
    readonly id: string;
    readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly path: string;
    readonly parameters: readonly PortableHttpParameter[];
    readonly responses: readonly PortableHttpResponse[];
    readonly requestBody?: {
        readonly required: boolean;
        readonly schema: string;
    };
    readonly source: string;
    readonly pointer: string;
}

export interface PortableHttpContract extends PortableContract<'http'> {
    readonly version: 1;
    readonly schemas: readonly PortableSchema[];
    readonly operations: readonly PortableHttpOperation[];
}

type Keywords = Readonly<Record<string, true>>;

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

export interface PortableSchema {
    readonly id: string;
    readonly source: string;
    readonly pointer: string;
    readonly schema: JsonValue;
}

export interface PortableSource {
    readonly id: string;
    readonly sha256: string;
}

export interface PortableContract<TProtocol extends string = string> {
    readonly version: number;
    readonly protocol: TProtocol;
    readonly sources: readonly PortableSource[];
}

type Provenance = {
    readonly kind: 'declared' | 'static' | 'observed';
    readonly source: string;
};

type Route = {
    readonly pattern: string;
    readonly parameters: readonly string[];
};

type RouteEvidence = {
    readonly subject: string;
    readonly route: Route;
    readonly file?: string;
    readonly provenance: {
        readonly kind: 'static' | 'observed';
        readonly source: string;
    };
};

type RouteAssociation = {
    readonly pageId: string;
    readonly subject: string;
    readonly source: string;
};

type ElementLocator = {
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

type PageElement = {
    readonly id: string;
    readonly provenance: Provenance;
    readonly locator: ElementLocator;
    readonly control?: 'textInput';
} | {
    readonly id: string;
    readonly provenance: Provenance;
    readonly opaque: string;
};

type Page = {
    readonly id: string;
    readonly path: string;
    readonly route?: Route;
    readonly provenance: Provenance;
    readonly marker?: string;
    readonly elements: readonly PageElement[];
};

export type WebContract = {
    readonly version: 1;
    readonly protocol: 'web';
    readonly pages: readonly Page[];
    readonly routeEvidence?: readonly RouteEvidence[];
    readonly routeAssociations?: readonly RouteAssociation[];
};

/** Writes what it needs into `cwd`, an empty directory, and returns a configured `source`. */
type SourceFixture = (cwd: string) => Promise<unknown>;

/** A driver that says nothing about its identities adds none to what a filter takes. */
type Known<Id> = unknown extends Id ? never : Id;

type AnyId<Id> = Id | string | number | boolean;

type Names<C> = C extends DocumentSchemas ? keyof C & string : string;

type Dynamic<Id> = Document & {
    readonly _id: AnyId<Id>;
};

/**
 * An output with its declared `_id`. One that may be left out can hold the identity the driver
 * generated, when the schema drops it instead of refusing it, so the type says so.
 */
type Declared<O, Id> = undefined extends O[keyof O & '_id'] ? {
    [F in keyof O as F extends '_id' ? never : F]: O[F];
} & {
    readonly _id: Exclude<O[keyof O & '_id'], undefined> | Id;
} : O;

/** The output of a schema with its identity, which the schema may leave out. */
type StoredOutput<O, Id> = O extends object ? '_id' extends keyof O ? Declared<O, Id> : O & {
    readonly _id: AnyId<Id>;
} : Dynamic<Id>;

/** The input of a schema, which may carry the identity to store it under. */
type StoredInput<I, Id> = I extends object ? '_id' extends keyof I ? I : I & {
    readonly _id?: AnyId<Id>;
} : Document;

/** A document of a collection as the client gives it back. */
export type Stored<C, K, Id> = C extends DocumentSchemas ? StoredOutput<StandardSchemaV1.InferOutput<C[K & keyof C]>, Id> : Dynamic<Id>;

type Input<C, K, Id> = C extends DocumentSchemas ? StoredInput<StandardSchemaV1.InferInput<C[K & keyof C]>, Id> : Document;

/** Equality on the top-level fields that compare: scalars and identities, typed as they are read. */
export type Filter<C, K, Id> = C extends DocumentSchemas ? {
    readonly [F in keyof Stored<C, K, Id> as [Extract<Stored<C, K, Id>[F], FilterValue | Id>] extends [
        never
    ] ? never : F]?: Extract<Stored<C, K, Id>[F], FilterValue | Id>;
} : DocumentFilter<Id>;

/**
 * A name typed as a union takes only a value that suits every collection it may be, so it cannot
 * take the document or the identity of another collection.
 */
type InputOf<C, K, Id> = (K extends unknown ? (document: Input<C, K, Id>) => void : never) extends (document: infer V) => void ? V : never;

type IdOf<C, K, Id> = (K extends unknown ? (id: Stored<C, K, Id>['_id']) => void : never) extends (id: infer V) => void ? V : never;

export interface Collections<C, Id> {
    /** Every match, in ascending `_id` order when the driver has one. */
    find<const K extends Names<C>>(collection: K, filter?: Filter<C, K, Id>): Promise<readonly Stored<C, K, Id>[]>;
    /** The only match; rejects when there is none or more than one. */
    one<const K extends Names<C>>(collection: K, filter?: Filter<C, K, Id>): Promise<Stored<C, K, Id>>;
    count<const K extends Names<C>>(collection: K, filter?: Filter<C, K, Id>): Promise<number>;
    /** Stores the output of the schema and gives back the stored document with its `_id`. */
    insert<const K extends Names<C>>(collection: K, document: InputOf<C, K, Id>): Promise<Stored<C, K, Id>>;
}

export interface CollectionById<C, Id> {
    /** The document stored under exactly this identity, or `undefined`. */
    get<const K extends Names<C>>(collection: K, id: IdOf<C, K, Id>): Promise<Stored<C, K, Id> | undefined>;
}

export interface CollectionFirst<C, Id> {
    /** The match with the lowest `_id`, or `undefined`. */
    first<const K extends Names<C>>(collection: K, filter?: Filter<C, K, Id>): Promise<Stored<C, K, Id> | undefined>;
}

/**
 * Typed access to the collections of a document database, for assertions and fixtures; there is no
 * update or delete. `get` and `first` exist only where the type of the driver proves them. Without a
 * driver type it is that of a database with exact identities and order.
 *
 * @typeParam C - The Standard Schemas given by collection; without them documents are plain.
 * @remarks Disposing it, or the scope that built it, closes its connection. Only resources that
 * Tinfra itself starts offer one, so fixtures are never written to a borrowed database.
 */
export type DocumentClient<C extends DocumentSchemas | undefined = undefined, D extends DocumentDriver = DocumentDriver<object, true, true>> = D extends DocumentDriver<infer Id, infer Identity, infer Ordered> ? Collections<C, Known<Id>> & ([Identity] extends [true] ? CollectionById<C, Known<Id>> : object) & ([Ordered] extends [true] ? CollectionFirst<C, Known<Id>> : object) & AsyncDisposable : never;

/** What the database under test needs. */
export interface DocumentConformanceOptions {
    /** The outputs of the running server, such as `url`. */
    readonly outputs: Readonly<Record<string, string>>;
    /** A database the suite may write to; every collection it creates starts with `prefix`. */
    readonly database: string;
    /** Start of the collection names the suite uses; the suite does not remove them, so use a throwaway server. */
    readonly prefix: string;
}

/**
 * The checks every {@link DocumentDriver} must pass, with those of identity and of order for a
 * driver that declares them.
 */
export declare function runDocumentDriverConformance<Id>(driver: DocumentDriver<Id>, options: DocumentConformanceOptions): readonly DocumentConformanceCheck[];

/** A document as a store holds it, with its identity in `_id`. */
export type Document = Readonly<Record<string, unknown>>;

/** The values a filter can compare with equality. */
export type FilterValue = string | number | boolean | null;

/** Standard Schemas by collection name, to type and validate what a document client reads and inserts. */
export type DocumentSchemas = Readonly<Record<string, StandardSchemaV1>>;

/** Equality on top-level fields, with a scalar or one of the identities of the driver. */
export type DocumentFilter<Id = never> = Readonly<Record<string, FilterValue | Id>>;

/** What the store under test needs. */
export interface KeyValueConformanceOptions {
    /** The outputs of the running store, such as `url`. */
    readonly outputs: Readonly<Record<string, string>>;
    /** Every key the suite touches starts with it, and the suite removes them; use one nobody else uses. */
    readonly prefix: string;
    /** Set to `false` for a technology without publish/subscribe: the suite checks it offers none. Default `true`. */
    readonly pubsub?: boolean;
    /** Set to `false` for a technology without numbered databases: the suite checks it offers none. Default `true`. */
    readonly databases?: boolean;
}

/**
 * The checks every {@link KeyValueDriver} must pass: values of any shape, missing keys, overwrite,
 * delete, pattern scans, lifetimes in milliseconds, numbered databases and publish/subscribe (or,
 * with `databases: false` or `pubsub: false`, that it offers none), a connection attempt that is
 * already cancelled, and a connection that closes twice.
 *
 * @param driver - The driver under test.
 * @param options - A running store and a key prefix the suite may use and clean.
 * @returns Checks to run one by one from your test runner; they need the store in `options`.
 * @example
 * ```ts
 * for (const check of conformance.keyValue(driver, { outputs, prefix: 'tinfra:conf:' }))
 *   it(check.name, () => check.run());
 * ```
 */
export declare function runKeyValueDriverConformance(driver: KeyValueDriver, options: KeyValueConformanceOptions): readonly KeyValueConformanceCheck[];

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

/** A connection that has numbered databases, publish/subscribe, or both. */
type Numbered = KeyValueConnection & Required<Pick<KeyValueConnection, 'select'>>;

type Publishing = KeyValueConnection & Required<Pick<KeyValueConnection, 'publish' | 'channels' | 'subscribe'>>;

type SpecWithSelect<Conn> = Required<Pick<KeyValueDriverSpec<Conn>, 'select'>>;

type SpecWithPubsub<Conn> = Required<Pick<KeyValueDriverSpec<Conn>, 'publish' | 'channels' | 'subscribe'>>;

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
 * Typed access to the rows of a database, generated from its schema, for assertions and fixtures;
 * there is no update or delete. Only resources that Tinfra itself starts offer one.
 *
 * @typeParam S - The generated `schema`, so table names, keys, filters and rows are checked.
 * @typeParam D - The driver, which proves whether the client has `sql`.
 * @remarks Disposing it, or the scope that built it, closes its connection.
 */
export type RelationalClient<S extends DatabaseSchema, D extends RelationalDriver = RelationalDriver> = Tables<S> & SqlMember<D> & AsyncDisposable;

/** What the database under test must already contain. */
export interface RelationalConformanceOptions {
    /** The outputs of the running database, such as `url`. */
    readonly outputs: Readonly<Record<string, string>>;
    /** A table that exists, has a primary key and holds `rows`. */
    readonly table: string;
    /** The columns and primary key the catalog must report for `table`. */
    readonly schema: TableSchema;
    /** Every row of `table`, ordered by its first primary key column; at least two. */
    readonly rows: readonly Readonly<Record<string, unknown>>[];
}

/**
 * The checks every {@link RelationalDriver} must pass: catalog, ordered and filtered selects, counts,
 * a connection attempt that is already cancelled, and a connection that closes twice.
 *
 * @param driver - The driver under test.
 * @param options - A running database with a known table.
 * @returns Checks to run one by one from your test runner; they need the database in `options`.
 * @example
 * ```ts
 * for (const check of conformance.relational(driver, { outputs, table, schema, rows }))
 *   it(check.name, () => check.run());
 * ```
 */
export declare function runRelationalDriverConformance(driver: RelationalDriver, options: RelationalConformanceOptions): readonly RelationalConformanceCheck[];

/** A parameterized query: the text never contains a value. */
export interface SqlQuery {
    readonly text: string;
    readonly values: readonly unknown[];
}

/** The kind of integrity rule a statement broke. */
export type ConstraintKind = 'unique' | 'foreignKey' | 'notNull' | 'check';

/** A spec that can isolate databases. */
export type IsolatingSpec<Conn> = RelationalDriverSpec<Conn> & {
    readonly isolation: IsolationSpec<Conn>;
};

/** A value the SQL tag binds as a parameter. Exact large integers and decimals travel as strings. */
export type SqlValue = string | number | boolean | Date | Uint8Array | null;

/**
 * What a statement's rows look like before any validation: `named` records keyed by column name,
 * checked for every row, or `unknown` when the driver promises nothing.
 */
export type SqlRows = 'named' | 'unknown';

export type NamedRow = Readonly<Record<string, unknown>>;

export interface SqlConnection extends RelationalConnection {
    /**
     * Runs the one statement written around the values and gives back its rows, or none for a
     * statement that returns no rows. Values are bound by the technology's own parameters.
     *
     * @param text - The pieces of the statement; a value goes between each two of them.
     */
    sql(text: readonly string[], values: readonly SqlValue[]): Promise<readonly unknown[]>;
}

type Tag<Result> = (text: TemplateStringsArray, ...values: readonly SqlValue[]) => Promise<Result>;

/** `sql.one`: exactly one returned row, validated when a schema is given. */
export interface SqlOne<Raw> extends Tag<Raw> {
    <S extends StandardSchemaV1>(schema: S): Tag<StandardSchemaV1.InferOutput<S>>;
}

/** The SQL template tag. A schema validates every returned row and types the result. */
export interface Sql<Raw = unknown> extends Tag<readonly Raw[]> {
    <S extends StandardSchemaV1>(schema: S): Tag<readonly StandardSchemaV1.InferOutput<S>[]>;
    readonly one: SqlOne<Raw>;
}

/** The `sql` member a client has when the type of its driver proves the capability. */
export type SqlMember<D extends RelationalDriver> = D extends SqlDriver<infer Rows> ? {
    readonly sql: Sql<[Rows] extends ['named'] ? NamedRow : unknown>;
} : object;

type Names<S> = keyof S & string;

/** The tables whose schema has a primary key, which `get` and `first` need. */
type Keyed<S extends DatabaseSchema> = {
    [T in Names<S>]: S[T]['primaryKey'] extends readonly [] ? never : T;
}[Names<S>];

/** The key of a table; one whose key columns are not known by type is checked at run time only. */
type DeclaredKey<T extends TableSchema> = number extends T['primaryKey']['length'] ? unknown : Key<T>;

/**
 * A name typed as a union takes only a value that suits every table it may be, so it cannot take
 * the key or the row of another table.
 */
type KeyOf<S extends DatabaseSchema, T extends keyof S> = (T extends unknown ? (key: DeclaredKey<S[T]>) => void : never) extends (key: infer K) => void ? K : never;

type InsertOf<S extends DatabaseSchema, T extends keyof S> = (T extends unknown ? (values: Insert<S[T]>) => void : never) extends (values: infer V) => void ? V : never;

/** Table helpers for scalar lookups and simple inserts; anything richer is SQL. */
export interface Tables<S extends DatabaseSchema> {
    /** The row with this whole primary key, or `undefined`. */
    get<const T extends Keyed<S>>(table: T, key: KeyOf<S, T>): Promise<Row<S[T]> | undefined>;
    /** The match with the lowest primary key, or `undefined`. */
    first<const T extends Keyed<S>>(table: T, where?: Where<S[T]>): Promise<Row<S[T]> | undefined>;
    /** The only match; rejects when there is none or more than one. */
    one<const T extends Names<S>>(table: T, where?: Where<S[T]>): Promise<Row<S[T]>>;
    /** Every match, in ascending primary key order where the table has one. */
    find<const T extends Names<S>>(table: T, where?: Where<S[T]>): Promise<readonly Row<S[T]>[]>;
    count<const T extends Names<S>>(table: T, where?: Where<S[T]>): Promise<number>;
    /** The stored row, including what the database filled in. */
    insert<const T extends Names<S>>(table: T, values: InsertOf<S, T>): Promise<Row<S[T]>>;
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

export declare function runRunnerConformance(options: RunnerConformanceOptions): readonly RunnerConformanceCheck[];

/** How a build runs. */
export interface BuildOptions {
    /** Cancels the build. */
    readonly signal: AbortSignal;
    /** Called with each line the builder prints while it works (steps, output of commands). */
    readonly onProgress?: (line: string) => void;
}

/**
 * The checks every {@link ContainerRuntime} must pass: labels, random and pinned ports, exec,
 * idempotent removal, leaving nothing behind when a run is aborted, binds, anonymous volumes,
 * capabilities, the host network, a graceful stop that an aborted signal cuts short, early output
 * with, for a runtime that has `inspect`, the running state and image health, and, given
 * `restart`, that logs since the last start leave the earlier run out.
 *
 * @param runtime - The runtime under test.
 * @param options - The image to run.
 * @returns Checks to run one by one from your test runner; they need a real platform.
 * @remarks Pinned ports can collide across sessions; the default random port avoids this.
 * @example
 * ```ts
 * for (const check of conformance.container(docker())) it(check.name, () => check.run());
 * ```
 */
export declare function runContainerConformance(runtime: ContainerRuntime, options?: ContainerConformanceOptions): readonly ContainerConformanceCheck[];

export interface ContainerConformanceOptions {
    /** An image that provides `httpd` and `sleep`, such as busybox; default `busybox:1.36`. */
    readonly image?: string;
    /**
     * Restarts a container by its id, with the means of the platform. With it, the suite checks that
     * `logs({ sinceStart: true })` leaves the earlier run out.
     */
    readonly restart?: (id: string) => Promise<void>;
}

/** How long a private copy of a resource lives: for one test, or for every test of one file. */
export type IsolationScope = 'suite' | 'test';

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
    /**
     * Builds the `client` a test receives when the binding asks for none of its own. Only resources
     * that Tinfra starts have one, so nothing is ever written to a borrowed target.
     */
    readonly dataClient?: DataClient<unknown>;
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

/** Where a published container port is reachable from the test process. */
export interface Address {
    readonly host: string;
    readonly port: number;
}

/**
 * The named endpoints of a container, each one an output. The shape of one is written here and not
 * named: a consumer's inferred type could not refer to a name this package does not export.
 */
export type Endpoints = Readonly<Record<string, {
    /** What is spoken there, such as `http`, `grpc` or `tcp`: probes select by it. */
    readonly protocol: string;
    /** Port inside the container, published on a random host port of 127.0.0.1. */
    readonly port: number;
    /**
     * Fixed host port.
     *
     * @remarks Pinned ports collide when sessions run together; random ports avoid this. Not
     * allowed with `network: 'host'`, where `port` is already the host's.
     */
    readonly hostPort?: number;
}>>;

/** The names of the declared endpoints; none without them. */
type EndpointName<E> = E extends Endpoints ? keyof E & string : never;

/** The endpoint names an HTTP probe can use; a protocol known only as text is checked when run. */
type HttpEndpoint<E> = E extends Endpoints ? {
    [K in keyof E]: string extends E[K]['protocol'] ? K : E[K]['protocol'] extends 'http' | 'https' ? K : never;
}[keyof E] & string : never;

/** Readiness whose TCP and HTTP conditions, also inside groups, can name their endpoint. */
type ContainerReady<E> = Ready<Exclude<ReadyLeaf, {
    readonly type: 'tcp' | 'http';
}> | (Extract<ReadyLeaf, {
    type: 'tcp';
}> & {
    readonly endpoint?: EndpointName<E>;
}) | (Extract<ReadyLeaf, {
    type: 'http';
}> & {
    readonly endpoint?: HttpEndpoint<E>;
})>;

interface ContainerCommon<Extra extends string, E extends Endpoints | undefined> {
    /** Image pull policy for `image`; defaults to `missing`. Not allowed with `build`. */
    readonly pull?: ContainerSpec['pull'];
    /**
     * The addresses the container listens on, by name. Each name is an output: a URL for `http` and
     * `https`, `host:port` for other protocols, unless `expose` builds it. A container without
     * endpoints has none of these and needs an `exec` probe.
     */
    readonly endpoints?: E;
    /**
     * `host` runs the container in the network namespace of the host, for a process that must reach
     * a listener on the host's 127.0.0.1 or listen on a fixed host port. Absent, the container has
     * its own network and the ports of its endpoints are published on random host ports.
     *
     * @remarks Only on a Linux Docker engine, where the host is the machine; Docker Desktop's host
     * is a virtual machine. The container shares every host port, so concurrent sessions collide on
     * any fixed port it listens on.
     */
    readonly network?: 'host';
    /**
     * Host paths to bind and container paths that get an anonymous volume. Targets are absolute,
     * unique and without `:`. A relative bind source is resolved against the working directory, and a
     * source that does not exist fails the resource before the container is created: Docker would
     * create it as a root-owned directory. A volume lives and dies with the container.
     */
    readonly mounts?: ContainerSpec['mounts'];
    /** Linux capabilities to add, by name without `CAP_` (`SYS_ADMIN`). */
    readonly capAdd?: readonly string[];
    /** Linux capabilities to drop (`ALL`); applied before `capAdd`, so `ALL` plus a few is a whitelist. */
    readonly capDrop?: readonly string[];
    /**
     * Milliseconds the container gets to stop after its stop signal before it is killed; an integer
     * from 0, default 10 000. An engine that takes whole seconds rounds up.
     */
    readonly stopTimeoutMs?: number;
    /** Environment of the container; values may be references to other resources. */
    readonly env?: Readonly<Record<string, Input>>;
    /** Overrides the image command. */
    readonly command?: readonly string[];
    /**
     * When the container counts as ready: one condition, or `all` or `any` of several under a shared
     * `timeoutMs`. Defaults to TCP with a 30 second timeout on the only declared port; with several,
     * name one in `ready.endpoint`.
     */
    readonly ready?: NoInfer<ContainerReady<E>>;
    /**
     * Work to do once the probe passes and before anything depends on the container: migrations, a
     * seed. A failure fails the resource, with the container removed.
     */
    readonly afterReady?: (outputs: Readonly<Record<string, string>>, context: {
        readonly signal: AbortSignal;
    }) => Promise<void>;
    /**
     * Outputs built from a published address, such as a connection URL. A key named after an endpoint
     * replaces the value of that output; any other needs a single published port.
     */
    readonly expose?: Readonly<Record<Extra, (address: Address) => string>>;
}

/**
 * What a container resource runs: an image that exists, or one the project builds from its own
 * Dockerfile; exactly one of `image` and `build`.
 */
export type ContainerOptions<Extra extends string = string, E extends Endpoints | undefined = Endpoints | undefined> = ContainerCommon<Extra, E> & ({
    /** Image reference, pulled when it is not present. */
    readonly image: string;
    readonly build?: never;
} | {
    /**
     * Builds the image from a Dockerfile before the container starts (see `BuildSpec`); a
     * relative `context` is resolved against the working directory. The build is not part of
     * the readiness timeout.
     */
    readonly build: BuildSpec;
    readonly image?: never;
});

/** The outputs of a container resource: one per endpoint and per key of `expose`. */
export type ContainerOutputs<Extra extends string = string, E extends Endpoints | undefined = undefined> = {
    readonly [K in EndpointName<E> | Extra]: string;
};

/**
 * A container that Tinfra starts for the session and removes afterwards.
 *
 * It needs the `containers` capability (`tinfra.use(docker())`);
 * without it the session fails with a message that says so. The container is
 * labelled with `tinfra.session` and `tinfra.resource`, and removed even when the session fails.
 *
 * @typeParam Extra - Names of the outputs declared in `expose`.
 * @typeParam E - The declared endpoints, with their protocols.
 * @param options - Image or Dockerfile build, endpoints, mounts, environment, readiness and derived
 * outputs.
 * @returns A resource with one output per endpoint and per `expose` key, and no other.
 * @throws If an option is unknown, not exactly one of `image` and `build` is given, an endpoint,
 * mount, capability or `stopTimeoutMs` holds an invalid value, an output is called `client` or
 * `clients`, or a probe or `expose` key could mean more than one port.
 * @remarks Pinned host ports collide across concurrent sessions; the default random port does not.
 * With `network: 'host'` nothing is published: endpoints are reached on 127.0.0.1 at their own port.
 * @example
 * ```ts
 * const redis = container({
 *   image: 'redis:7',
 *   endpoints: { url: { protocol: 'redis', port: 6379 } },
 *   ready: { type: 'exec', command: ['redis-cli', 'ping'] },
 *   expose: { url: ({ host, port }) => `redis://${host}:${port}` },
 * });
 * // The project's own application, built from its Dockerfile; `url` is `http://127.0.0.1:<port>`:
 * container({
 *   build: { context: '.' },
 *   endpoints: { url: { protocol: 'http', port: 3000 } },
 *   ready: { type: 'http', path: '/health' },
 * });
 * // A proxy that must reach a listener on the host, on a fixed host port:
 * container({
 *   image: 'nginx:stable-alpine',
 *   network: 'host',
 *   endpoints: { url: { protocol: 'http', port: 80 } },
 *   mounts: [
 *     {
 *       type: 'bind',
 *       source: './proxy.conf',
 *       target: '/etc/nginx/templates/default.conf.template',
 *       readOnly: true,
 *     },
 *   ],
 * });
 * ```
 */
export declare function container<const Extra extends string = never, const E extends Endpoints | undefined = undefined>(options: ContainerOptions<Extra, E>): Omit<Resource<ContainerOutputs<Extra, E>, ContainerOptions<Extra, E>>, 'endpoints'> & {
    readonly endpoints: {
        readonly [K in keyof E & string]: E[K & keyof E];
    };
    readonly provider: {
        readonly ownership: 'owned';
    };
    readonly isolation?: never;
};

/**
 * One condition, or a group of them, that says when a resource is usable; HTTP accepts any 2xx
 * unless a status is specified. The conditions of a group are waited for at once, and the group's
 * `timeoutMs` bounds all of them. `Leaf` is what one kind of resource can observe.
 */
export type Ready<Leaf = {
    readonly type: 'tcp';
    readonly timeoutMs?: number;
} | {
    readonly type: 'exec';
    readonly command: readonly string[];
    readonly timeoutMs?: number;
} | {
    readonly type: 'http';
    readonly path: string;
    readonly status?: number;
    readonly timeoutMs?: number;
}
/** Matches a line that this start wrote so far, also before the wait began. */
 | {
    readonly type: 'log';
    readonly matches: RegExp;
    readonly timeoutMs?: number;
}
/** The health check of the image reports healthy; refused when the image has none. */
 | {
    readonly type: 'imageHealth';
    readonly timeoutMs?: number;
} | {
    readonly type: 'probe';
    /** Retried while it resolves `false`; `signal` aborts at the deadline or on cancellation. */
    probe(outputs: Readonly<Record<string, string>>, options: {
        readonly signal: AbortSignal;
    }): Promise<boolean>;
    readonly timeoutMs?: number;
}> = Leaf
/** Every condition; what can stop being true is still true when the last one is met. */
 | {
    readonly all: readonly [Ready<Leaf>, ...Ready<Leaf>[]];
    readonly timeoutMs?: number;
    readonly any?: never;
}
/** The first condition that is met. */
 | {
    readonly any: readonly [Ready<Leaf>, ...Ready<Leaf>[]];
    readonly timeoutMs?: number;
    readonly all?: never;
};

export type ReadyLeaf = Extract<Ready, {
    readonly type: string;
}>;

/** Package managers supported by frontend start plans. */
export type FrontendManager = 'npm' | 'pnpm' | 'bun' | 'yarn';

/** A limitation or conflict discovered while inspecting or planning a frontend. */
export interface FrontendDiagnostic {
    readonly code: string;
    readonly message: string;
    readonly source?: string;
}

/** Inspection facts with their source; these do not select or execute anything. */
export interface FrontendEvidence {
    readonly managers: readonly {
        readonly name: FrontendManager;
        readonly source: string;
    }[];
    readonly scripts: readonly {
        readonly name: string;
        readonly source: string;
        readonly fixedPort?: number;
    }[];
    readonly diagnostics: readonly FrontendDiagnostic[];
}

/** Data for an explicitly authorized service start, not a running process. */
export interface StartPlan {
    /** Executable and arguments, without a shell command string. */
    readonly command: readonly string[];
    readonly cwd: string;
    /** Environment overrides passed to the selected script. */
    readonly env: Readonly<Record<string, string>>;
    readonly port: {
        readonly kind: 'fixed';
        readonly value: number;
    };
    readonly readiness: {
        readonly type: 'http' | 'tcp';
        readonly path?: string;
    };
    readonly diagnostics: readonly FrontendDiagnostic[];
}

/** A start plan or the diagnostics preventing a plan. */
export type StartPlanResult = {
    readonly ok: true;
    readonly plan: StartPlan;
} | {
    readonly ok: false;
    readonly diagnostics: readonly FrontendDiagnostic[];
};

export type WebDiscoveryLevel = 'N0' | 'N1';

/** JSON-compatible evidence, independent of any framework or browser. */
export type WebEvidenceValue = null | boolean | number | string | readonly WebEvidenceValue[] | {
    readonly [key: string]: WebEvidenceValue;
};

export interface WebEvidence {
    /** Facts with the same kind and subject describe the same thing. */
    readonly kind: string;
    readonly subject: string;
    readonly value: WebEvidenceValue;
    readonly provenance: {
        readonly kind: 'static' | 'observed';
        readonly source: string;
    };
}

export interface WebDiscoveryDiagnostic {
    readonly code: string;
    readonly message: string;
    readonly source?: string;
}

export interface ImportDiagnostic {
    readonly code: string;
    readonly message: string;
    readonly source?: string;
    readonly pointer?: string;
}

export interface ImportResult<TContract> {
    readonly contract: TContract;
    readonly diagnostics: readonly ImportDiagnostic[];
}

export declare const httpMethods: readonly ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export type DiscoveryMethod = (typeof httpMethods)[number];

export interface OperationSelection {
    readonly id: string;
    readonly path: string;
    readonly method?: DiscoveryMethod;
}
````
