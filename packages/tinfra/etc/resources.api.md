# Public API: tinfra/resources

<!-- Changes require maintainer review. -->

## Exports

````text
/**
 * The MongoDB identity. Its own name, so that a project that emits declarations can write it without
 * depending on `bson`: strict package layouts do not let it name a dependency of Tinfra.
 */
export interface ObjectId extends BsonObjectId {
}

/** Options of the MongoDB resource. */
export interface MongoOptions {
    /** Root user, created on first start; give it together with `password`. */
    readonly username?: string;
    /** Root password; give it together with `username`. */
    readonly password?: string;
}

/**
 * A MongoDB server in a container, ready when the real server answers `ping` (not the temporary
 * one of the first start).
 *
 * Needs the `containers` capability. Nothing is persisted beyond the session.
 *
 * @param options - `username` and `password` for the root user, plus `container` (image, port and the
 * rest of how it runs); all optional.
 * @returns A resource with the outputs `url` (credentials URL-encoded, `authSource=admin`), `host`, `port` and `address`.
 * @remarks With `database`, each test receives a typed `client` of its documents; `collections`
 * validates them. Without `database` there is no client.
 * @example
 * ```ts
 * const t = tinfra
 *   .use(docker())
 *   .bind('mongo', mongo({ username: 'app', password: 's3cret', database: 'app' }));
 * ```
 */
export declare const mongo: import("../index.js").DocumentResourceFactory<MongoOptions, "url", {
    readonly isolation?: never;
}, "mongodb", import("../index.js").DocumentDriver<import("../index.js").ObjectId, true, true>>;

/**
 * A Dragonfly server in a container, ready when it answers `PING`.
 *
 * Needs the `containers` capability. It speaks the Redis protocol, so it takes the same options and
 * the same client as `redis()`.
 *
 * @param options - `password`, `args` and `container`; all optional.
 * @returns A resource with the outputs `url`, `host`, `port` and `address`.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('cache', dragonfly());
 * ```
 */
export declare const dragonfly: import("../index.js").KeyValueResourceFactory<RedisOptions, "url", {
    readonly isolation?: never;
}, "redis", import("../index.js").KeyValueConnection & Required<Pick<import("../index.js").KeyValueConnection, "select">> & Required<Pick<import("../index.js").KeyValueConnection, "publish" | "channels" | "subscribe">>>;

/**
 * A Redis server in a container, ready when it answers `PING`.
 *
 * Needs the `containers` capability. Nothing is persisted beyond the session.
 *
 * @param options - `password`, `args` and `container` (image, port and the rest of how it runs);
 * all optional.
 * @returns A resource with the outputs `url` (the password, if any, is URL-encoded), `host`, `port` and `address`.
 * @remarks With a password, `container.command` is refused: it would drop it. A test
 * that binds it gets `client`, a typed client of its keys that connects when first used.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('cache', redis({ password: 's3cret' }));
 * ```
 */
export declare const redis: import("../index.js").KeyValueResourceFactory<RedisOptions, "url", {
    readonly isolation?: never;
}, "redis", import("../index.js").KeyValueConnection & Required<Pick<import("../index.js").KeyValueConnection, "select">> & Required<Pick<import("../index.js").KeyValueConnection, "publish" | "channels" | "subscribe">>>;

/**
 * A Valkey server in a container, ready when it answers `PING`.
 *
 * Needs the `containers` capability. It speaks the Redis protocol, so it takes the same options and
 * the same client as `redis()`.
 *
 * @param options - `password`, `args` and `container`; all optional.
 * @returns A resource with the outputs `url`, `host`, `port` and `address`.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('cache', valkey());
 * ```
 */
export declare const valkey: import("../index.js").KeyValueResourceFactory<RedisOptions, "url", {
    readonly isolation?: never;
}, "redis", import("../index.js").KeyValueConnection & Required<Pick<import("../index.js").KeyValueConnection, "select">> & Required<Pick<import("../index.js").KeyValueConnection, "publish" | "channels" | "subscribe">>>;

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

/** Options specific to MySQL. */
export interface MysqlOptions {
    /** Defaults to `app`. */
    readonly database?: string;
    /** Password of the `root` account. Defaults to `tinfra`: the container only listens on 127.0.0.1 and lives for one session. */
    readonly password?: string;
    /**
     * Command applying migrations on the host, with the database in `DATABASE_URL`. It runs once on
     * each new server, before anything depends on it; an isolated binding runs it on the template of
     * the copies instead. With a writable host path mounted, declare `{ command, history: 'migrator' }`.
     */
    readonly migrate?: NonNullable<DatabasePreparation['migrate']>;
}

/**
 * A MySQL 8 server in a container, ready when it answers over TCP.
 *
 * @remarks Needs the `containers` capability. Data lives and dies with the session, unless a
 * writable host path is mounted, which leaves its provenance uncertain for `migrate`. The account
 * is `root`, the only one that may create the databases that `isolate` needs.
 *
 * @param options - Database, root password, migration command and `container`, how it runs.
 * @returns A resource with the outputs `url` (credentials are URL-encoded), `host`, `port` and `address`.
 * @throws If `container` is invalid or its `env` contradicts the credentials or the port.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('db', mysql({ database: 'shop' }), { isolate: 'test' });
 * ```
 */
export declare const mysql: import("../index.js").RelationalResourceFactory<MysqlOptions, "url", {
    readonly isolation: import("../../../runtime/index.js").Isolation;
}, "mysql", import("../../../runtime/index.js").SqlDriver<"named">>;

/** Options specific to PostgreSQL. */
export interface PostgresOptions {
    /** Defaults to `app`. */
    readonly database?: string;
    /** Defaults to `postgres`. */
    readonly user?: string;
    /** Defaults to `tinfra`: the container only listens on 127.0.0.1 and lives for one session. */
    readonly password?: string;
    /**
     * Command applying migrations on the host, with the database in `DATABASE_URL`. It runs once on
     * each new server, before anything depends on it; an isolated binding runs it on the template of
     * the copies instead. With a writable host path mounted, declare `{ command, history: 'migrator' }`.
     */
    readonly migrate?: NonNullable<DatabasePreparation['migrate']>;
}

/**
 * A PostgreSQL server in a container, ready when it accepts TCP connections.
 *
 * @remarks Needs the `containers` capability. Data lives and dies with the session, unless a
 * writable host path is mounted, which leaves its provenance uncertain for `migrate`.
 *
 * @param options - Database credentials, migration command and `container`, how it runs.
 * @returns A resource with the outputs `url` (credentials are URL-encoded), `host`, `port` and `address`.
 * @throws If `container` is invalid or its `env` contradicts the credentials or the port.
 * @example
 * ```ts
 * const t = tinfra
 *   .use(docker())
 *   .bind('db', postgres({ database: 'shop', container: { image: 'postgres:16' } }));
 * await using lab = await t.start({ needs: ['db'] });
 * lab.values.db.url; // postgres://postgres:tinfra@127.0.0.1:49153/shop
 * ```
 */
export declare const postgres: import("../index.js").RelationalResourceFactory<PostgresOptions, "url", {
    readonly isolation: import("../../../runtime/index.js").Isolation;
}, "postgres", import("../../../runtime/index.js").SqlDriver<"named">>;

/** Options of a server that speaks the Redis protocol (Redis, Valkey, Dragonfly). */
export interface RedisOptions {
    /** Requires this password (`--requirepass`); by default the server is open on 127.0.0.1 for one session. */
    readonly password?: string;
    /**
     * Extra server arguments appended after the generated ones (`['--databases', '32']`); use them for
     * server settings the application needs. Unlike `container.command`, which is refused with a
     * password, they keep it.
     */
    readonly args?: readonly string[];
}

/** A statically analyzed Compose stack.
 * @typeParam S - The services and their declared output names.
 */
export interface ComposeImporter<S extends Services = Services> extends Importer<S> {
    readonly kind: 'tinfra.compose';
    readonly topology: Topology;
    readonly generator: GeneratorCapability;
}

/** Options for loading Compose sources and naming their generated infra type. */
export interface ComposeSourceOptions extends SourceOptions {
    /** Required when multiple input files or a basename/output collision makes the name ambiguous. */
    readonly name?: string;
}

/** Reads Compose sources and describes their services without starting them.
 * @typeParam S - The generated service output types.
 * @param files - Compose file paths or inline fragments, in merge order.
 * @param options - Working directory and interpolation variables.
 * @returns A Compose importer containing the topology and service resources.
 * @throws ComposeError when a source is invalid or unsupported.
 * @remarks Published host ports are always randomly assigned, even when the source pins one.
 * @example
 * ```ts
 * export default tinfra.include(compose<Infra>('./compose.yaml')).bind('api', ({ db }) => service({ ... }));
 * ```
 */
export declare function compose<S extends Services = Services>(files: ComposeInput | readonly ComposeInput[], options?: ComposeSourceOptions): ComposeImporter<S>;

/** Options of `network`. */
export interface NetworkOptions<Name extends string = string> {
    /**
     * The services your application calls, by name: the local address of a running one (as text, or
     * read from another resource with `ref` or `template`), or a function that plays its part.
     */
    readonly services?: Readonly<Record<Name, Input | ((request: Request) => Response | Promise<Response>)>>;
    /** Fixed ports, for an application that already has its addresses. */
    readonly ports?: Partial<Readonly<Record<NoInfer<Name>, number>>>;
    /** Where to listen. Default: `127.0.0.1`. `0.0.0.0` also lets containers and other machines in. */
    readonly host?: string;
}

/** Local addresses in front of your services, which can break the calls that go through them. */
export interface Network<Name extends string = string> extends AsyncDisposable {
    /** Give these to your application instead of the real addresses. */
    readonly url: Readonly<Record<Name, string>>;
    /**
     * Runs the scenario, then repeats it with two clients at once, breaking one call at a time and with
     * small changes to the example.
     *
     * @returns What was tried, when nothing broke; otherwise it rejects with `Fragile`.
     * @remarks It takes longer than the default timeout of most test runners: raise it.
     */
    survives<Data = undefined>(scenario: SurvivalScenario<Data> & {
        readonly given?: undefined;
    }): Promise<SurvivalReport>;
    survives<Given = never, Data = undefined>(scenario: SurvivalScenario<Data, Given> & Required<Pick<SurvivalScenario<Data, Given>, 'given'>>): Promise<SurvivalReport>;
    /** Stops a running scenario and frees the ports. */
    close(): Promise<void>;
}

/**
 * Declares a network that can fail between your application and the services that it calls. Nothing
 * listens until the resource starts: with `open`, or as a resource of a project.
 *
 * @remarks Preview: its API may change in a minor version. Each start is a network of its own, and
 * in a project every test gets one unless the binding says otherwise. Its outputs are the local
 * addresses by service name, so `ref(net, 'bank')` gives one to another resource.
 * @example
 * await using net = await open(network({ services: { bank: 'http://localhost:4001' } }));
 * // Give net.url.bank to your application, then:
 * await net.survives({ example, run, check });
 */
export declare function network<const Name extends string = never>(options?: NetworkOptions<Name>): Resource<Record<Name, string>, NetworkOptions<Name>, Network<Name>>;

/** Opens a data client on the outputs of a running resource; `signal` cancels it and closes it. */
export type DataClient<Client> = (outputs: Readonly<Record<string, string>>, context: {
    readonly signal: AbortSignal;
}) => Promise<Client>;

/** A resource whose tests get a `client` without the binding asking for one. */
export interface DataResource<Client> {
    readonly dataClient: DataClient<Client>;
}

/** What a test can do with the output of a service or a job. */
export interface ServiceLogs {
    /** Everything printed so far, on standard output and error, one line per line. */
    text(): Promise<string>;
    /** Resolves with the first line that matches, new or already printed; rejects with the tail of the log on timeout. */
    waitFor(pattern: string | RegExp, options?: {
        readonly timeoutMs?: number;
        readonly signal?: AbortSignal;
    }): Promise<string>;
}

/**
 * The log of a bound service or job, from its `log` output.
 *
 * @param outputs - What the binding gives the test; only `log` is read.
 * @returns Readers of that log; the log lives until the session releases the resource.
 * @example
 * ```ts
 * await logs(gateway).waitFor(/Module connected: greeter/);
 * ```
 */
export declare function logs(outputs: {
    readonly log: string;
}): ServiceLogs;

/**
 * Readiness for a local process: TCP or HTTP on its loopback port, a line it printed, a probe of
 * yours, staying alive (`started`), or nested `all`/`any` groups of them. A command or an image
 * health check needs a container.
 */
export type PortReady = Exclude<Ready<Extract<ReadyLeaf, {
    readonly type: 'tcp' | 'http' | 'log' | 'probe';
}> | StartedReady>, StartedReady>;

/** Readiness for a service that never listens, such as a background worker. */
export interface StartedReady {
    readonly type: 'started';
    /** How long the process must stay alive to count as ready; defaults to 1000 ms. */
    readonly settleMs?: number;
}

/**
 * Readiness for a service that listens on a Unix domain socket: ready when a connection to `path`
 * succeeds. `{dir}` in `path` is the private directory of this run, so the path is free to choose.
 */
export interface SocketReady {
    readonly type: 'socket';
    readonly path: string;
    /** How long to wait for the socket; defaults to 30 seconds. */
    readonly timeoutMs?: number;
}

/** What a caller can watch of a service while it starts; callbacks must not throw. */
export interface ServiceObserver {
    /**
     * Each line the process prints on standard output or error. Giving it means the process's error
     * output is no longer shown on this process's own: the caller decides what to do with it.
     */
    readonly output?: (line: string) => void;
    /** The port chosen for `{port}` or given by `listen`, before the process starts. */
    readonly port?: (port: number) => void;
}

/** How to start a local process and when it counts as ready. */
export interface ProcessConfig {
    /** Working directory. */
    readonly cwd: string;
    /** Executable and arguments; no shell is involved. */
    readonly command: readonly string[];
    readonly env?: Readonly<Record<string, string>>;
    /** Files written into the private `{dir}` before the process starts; see `ServiceOptions.files`. */
    readonly files?: Readonly<Record<string, string>>;
    /**
     * Variable that receives the port and fixed loopback port (1–65535), for HTTP/TCP readiness. A
     * port given by reference is not here: it is known only when its resource is ready.
     */
    readonly listen?: {
        readonly env?: string;
        readonly port?: number;
    };
    /** File that receives every line the process prints; set by the provider from the session. */
    readonly log?: string;
    /** When the process counts as ready; 30 seconds by default. */
    readonly ready: PortReady | StartedReady | SocketReady;
    readonly observe?: ServiceObserver;
}

/** How to run a command to completion. */
export type JobConfig = Omit<ProcessConfig, 'ready' | 'listen' | 'log'>;

export interface ServiceOptions {
    /**
     * Executable and arguments; no shell is involved. Every `{port}` is replaced by a free loopback
     * port chosen for this run, and then the process does not need to announce one.
     */
    readonly command: readonly string[];
    /** Working directory; defaults to the current one. */
    readonly cwd?: string;
    /** Environment of the process; values may be references to other resources and are never rewritten. */
    readonly env?: Readonly<Record<string, Input>>;
    /**
     * How a process that does not take `{port}` gets its loopback port, for HTTP/TCP readiness. `env`
     * names the variable that receives it; without `port` it is a free one. `port` is a number
     * (1–65535) or a `ref` to the `port` of a {@link port} resource, which gives the same port to
     * whoever else needs it first; it must be free before the process starts, and another process can
     * bind it after the check. Cannot be combined with `{port}`, and `env` must not give the variable
     * another value.
     */
    readonly listen?: {
        readonly env: string;
        readonly port?: number | Ref<'port'>;
    } | {
        readonly env?: never;
        readonly port: number | Ref<'port'>;
    };
    /**
     * Resources that must be ready before this one starts, besides the ones its `env` references.
     * Use it when the order matters but no value passes between them.
     */
    readonly dependsOn?: readonly Dependency[];
    /**
     * Executables the process needs on the host. Before any resource of the session starts, each one
     * is looked up in the `PATH` the process gets (its `env.PATH` when that is a literal string, else
     * this process's) and every missing one is reported at once, with its `hint`, as a
     * `TinfraError` with code `missing_binary`. A `bin` with a path separator is checked as a path.
     * `tinfra doctor` runs only this check. On Windows `PATHEXT` is honoured.
     */
    readonly requires?: readonly Requirement[];
    /**
     * Files written before the process starts, into a private directory that `{dir}` stands for in
     * `command`, `env`, the contents and the socket path, and that is removed when the process stops.
     * Names are relative to it; the files are readable by the owner only. Needs `ready: { type: 'socket' }`.
     */
    readonly files?: Readonly<Record<string, string>>;
    /**
     * What makes the process usable, 30 seconds by default: `tcp` or `http` on its loopback port, a
     * `log` line it prints, a `probe`, `all` or `any` of them, `started` for a process that only has
     * to stay alive, or `socket` for one that listens on a Unix domain socket. `url` needs `tcp`,
     * `http` or `listen`.
     */
    readonly ready: PortReady | StartedReady | SocketReady;
    /**
     * What is spoken at `url`, so that typed client factories can use it; `listen` alone says
     * nothing about it. Needs HTTP or TCP readiness.
     */
    readonly endpoints?: {
        readonly url: {
            readonly protocol: string;
        };
    };
    /** Watches the process: its output line by line and the port it was given. */
    readonly observe?: ServiceObserver;
}

export interface JobOptions {
    /** Executable and arguments; no shell is involved. */
    readonly command: readonly string[];
    /** Working directory; defaults to the current one. */
    readonly cwd?: string;
    /** Environment of the command; values may be references to other resources. */
    readonly env?: Readonly<Record<string, Input>>;
    /** Resources that must be ready before the command runs, besides the ones its `env` references. */
    readonly dependsOn?: readonly Dependency[];
    /** Watches the command's output line by line. */
    readonly observe?: ServiceObserver;
}

/** What `serviceWith` fixes for every service it creates. */
export interface ServiceDefaults {
    readonly cwd?: string;
    /** Merged under the `env` of each service; the service wins on a clash. */
    readonly env?: Readonly<Record<string, Input>>;
    readonly observe?: ServiceObserver;
    /** Added to the `dependsOn` of each service. */
    readonly dependsOn?: readonly Dependency[];
}

/**
 * A free loopback port, chosen before anything that needs it starts.
 *
 * Use it when a port must be known by something that starts earlier than the process that listens
 * on it: put `ref(reserved, 'port')` in the `env` of the earlier one, and pass a `ref` to it as the
 * `listen.port` of the service. Another process can still take the port before the service binds
 * it; the service checks it is free right before it starts.
 *
 * @returns A resource with the output `port`.
 * @example
 * ```ts
 * tinfra
 *   .bind('gatewayPort', port())
 *   .bind('gateway', ({ gatewayPort }) =>
 *     service({
 *       command: ['./gateway'],
 *       listen: { env: 'PORT', port: ref(gatewayPort, 'port') },
 *       ready: { type: 'tcp' },
 *     }));
 * ```
 */
declare function port(): Resource<{
    port: string;
}, undefined> & {
    readonly endpoints?: never;
    readonly provider: {
        readonly ownership: 'owned';
    };
    readonly isolation?: never;
};

/**
 * A local process that Tinfra starts for the session and stops afterwards, together with the
 * processes it started (it runs in its own process group).
 *
 * With a port, the process prints `TINFRA_READY http://127.0.0.1:<port>`, Tinfra fills `{port}` with
 * a free port, or `listen` says how the process takes it; Tinfra exposes it as `url`. With only
 * `started`, `log` or `probe` conditions and no `listen` there is no `url`. A free-port check cannot
 * reserve the port until the process binds it.
 *
 * @param options - Command, working directory, environment and readiness.
 * @returns A resource with the outputs `url` and `log`, `socket` and `log` with `socket`, or `log`
 * alone when nothing needs a port. Put references in `env` to start after other resources.
 * @example
 * ```ts
 * service({
 *   command: ['go', 'run', '.'],
 *   cwd: './backend',
 *   env: { DATABASE_URL: ref(db, 'url') },
 *   ready: { type: 'http', path: '/health' },
 * });
 * service({
 *   command: ['uvicorn', 'app:app', '--port', '{port}'],
 *   ready: { type: 'http', path: '/health' },
 * });
 * service({
 *   command: ['node', 'server.js'],
 *   listen: { env: 'PORT' },
 *   ready: { type: 'http', path: '/health' },
 * });
 * ```
 */
export declare function service(options: ServiceOptions & {
    readonly ready: Ready<Extract<PortReady, {
        readonly type: 'log' | 'probe';
    }> | StartedReady>;
    readonly listen?: never;
    readonly endpoints?: never;
}): Resource<{
    log: string;
}, ProcessConfig> & {
    readonly endpoints?: never;
    readonly provider: {
        readonly ownership: 'owned';
    };
    readonly isolation?: never;
};

export declare function service(options: ServiceOptions & {
    readonly ready: SocketReady;
    readonly endpoints?: never;
}): Resource<{
    socket: string;
    log: string;
}, ProcessConfig> & {
    readonly endpoints?: never;
    readonly provider: {
        readonly ownership: 'owned';
    };
    readonly isolation?: never;
};

export declare function service<const E extends {
    readonly url: {
        readonly protocol: string;
    };
} | undefined = undefined>(options: ServiceOptions & {
    readonly ready: PortReady;
    readonly endpoints?: (E & {
        readonly [K in Exclude<keyof E, 'url'>]: never;
    }) | undefined;
}): Omit<Resource<{
    url: string;
    log: string;
}, ProcessConfig>, 'endpoints'> & {
    readonly endpoints: {
        readonly [K in keyof E & string]: E[K & keyof E];
    };
    readonly provider: {
        readonly ownership: 'owned';
    };
    readonly isolation?: never;
};

/**
 * A `service` with shared settings, for a project whose services have the same environment or
 * working directory.
 *
 * @param defaults - `cwd`, `env`, `observe` and `dependsOn` to apply to each service.
 * @returns A function with the signature of {@link service}.
 * @example
 * ```ts
 * const kena = serviceWith({ env: { INFISICAL_URL: ref(infisical, 'url') } });
 * kena({ command: ['./gateway'], ready: { type: 'tcp' }, listen: { port: 4000 } });
 * ```
 */
export declare function serviceWith(defaults: ServiceDefaults): {
    (options: ServiceOptions & {
        readonly ready: Ready<Extract<PortReady, {
            readonly type: "log" | "probe";
        }> | StartedReady>;
        readonly listen?: never;
        readonly endpoints?: never;
    }): Resource<{
        log: string;
    }, ProcessConfig> & {
        readonly endpoints?: never;
        readonly provider: {
            readonly ownership: "owned";
        };
        readonly isolation?: never;
    };
    (options: ServiceOptions & {
        readonly ready: SocketReady;
        readonly endpoints?: never;
    }): Resource<{
        socket: string;
        log: string;
    }, ProcessConfig> & {
        readonly endpoints?: never;
        readonly provider: {
            readonly ownership: "owned";
        };
        readonly isolation?: never;
    };
    <const E extends {
        readonly url: {
            readonly protocol: string;
        };
    } | undefined = undefined>(options: ServiceOptions & {
        readonly ready: PortReady;
        readonly endpoints?: (E & { readonly [K in Exclude<keyof E, "url">]: never; }) | undefined;
    }): Omit<Resource<{
        url: string;
        log: string;
    }, ProcessConfig>, "endpoints"> & {
        readonly endpoints: { readonly [K in keyof E & string]: E[K & keyof E]; };
        readonly provider: {
            readonly ownership: "owned";
        };
        readonly isolation?: never;
    };
};

/**
 * A command that runs once, to completion, when the session starts it: migrations, a seed, a build.
 *
 * It is ready when the command exits 0, so what depends on it (through `ref(job, 'log')` or
 * `dependsOn`) starts afterwards. Any other end fails the session with the exit status and the end
 * of the output. The command stops with the session if it is still running.
 *
 * @param options - Command, working directory, environment and dependencies.
 * @returns A resource with the output `log`, the file with the command's output (see {@link logs}).
 * @example
 * ```ts
 * const t = tinfra
 *   .bind('db', postgres())
 *   .bind('migrated', ({ db }) => job({ command: ['./migrate', 'up'], env: { DATABASE_URL: ref(db, 'url') } }))
 *   .bind('api', ({ migrated }) =>
 *     service({ command: ['./api'], dependsOn: [migrated], listen: { port: 8080 }, ready: { type: 'tcp' } }));
 * ```
 */
export declare function job(options: JobOptions): Resource<{
    log: string;
}, JobConfig> & {
    readonly endpoints?: never;
    readonly provider: {
        readonly ownership: 'owned';
    };
    readonly isolation?: never;
};

/** Where a published container port is reachable from the test process. */
export interface Address {
    readonly host: string;
    readonly port: number;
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
 * It needs the `containers` capability (`tinfra.use(docker())`, or `capabilities.containers` in
 * `withSession`); without it the session fails with a message that says so. The container is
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
 * Infrastructure that already exists: staging, a shared database, a service someone else runs.
 *
 * Tinfra never starts, resets or removes it, and does not check that it is reachable.
 *
 * @param outputs - The outputs to expose, by name; they may hold secrets, so never log them.
 * @param options - `endpoints` says what is spoken at some of those outputs, so that typed client
 * factories can use them. It is not probed, and a URL without it proves no protocol.
 * @returns A borrowed resource that exposes exactly these outputs; use it wherever the owned
 * resource it stands in for would be used, for example in `tinfra.with({ db: external({ url }) })`.
 * @throws A `TinfraError` with code `invalid_options` if `endpoints` names something that is not one
 * of the outputs, or gives it anything but a protocol.
 * @example
 * ```ts
 * const db = external({ url: process.env.DATABASE_URL ?? '' });
 * const api = external({ url: 'https://api.test' }, { endpoints: { url: { protocol: 'http' } } });
 * ```
 */
export declare function external<const O extends Record<string, string>, const E extends Readonly<Record<string, {
    readonly protocol: string;
}>> | undefined = undefined>(outputs: O, options?: {
    readonly endpoints?: (E & {
        readonly [K in Exclude<keyof E, keyof O>]: never;
    }) | undefined;
}): Omit<Resource<{
    readonly [K in keyof O]: string;
}, O>, 'endpoints'> & {
    readonly endpoints: {
        readonly [K in keyof E & string]: E[K & keyof E];
    };
    readonly provider: {
        readonly ownership: 'borrowed';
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

/** A Compose path or an inline fragment. */
export type ComposeInput = string | {
    readonly services?: Record<string, unknown>;
    readonly [k: `x-${string}`]: unknown;
};

/** A collection of problems in Compose inputs. */
export declare class ComposeError extends TinfraError {
    readonly code: 'invalid_compose';
    /** Problems found while reading or validating the inputs. */
    readonly issues: readonly ComposeDiagnostic[];
    /**
     * Creates an error for all discovered problems.
     * @param issues - The problems to report.
     */
    constructor(issues: readonly ComposeDiagnostic[]);
}

/** One Compose file in memory: where it came from and its text. Inline fragments have no path. */
export interface ComposeFile {
    readonly name: string;
    readonly text: string;
}

/** One service of the supported Compose subset, after files are merged and variables resolved. */
export interface ServiceTopology {
    readonly name: string;
    readonly image: string;
    /** Container ports to publish on the host, in declaration order; the host side is always random. */
    readonly ports: readonly number[];
    readonly environment: Readonly<Record<string, string>>;
    /** Names of the services this one waits for. */
    readonly dependsOn: readonly string[];
    /** Whether the service declares a healthcheck (`up --wait` then waits for it to be healthy). */
    readonly healthcheck: boolean;
    readonly hints: ServiceHints;
}

/** What static analysis produces: nothing was started to build it. */
export interface Topology {
    /** The merged sources exactly as handed to `docker compose` (one file per input, in order). */
    readonly files: readonly ComposeFile[];
    /** Variables that interpolation resolved, handed to `docker compose` unchanged. */
    readonly env: Readonly<Record<string, string>>;
    readonly services: Readonly<Record<string, ServiceTopology>>;
}

/**
 * A problem in the Compose input, in the shape of a Standard Schema issue; it is never ignored.
 */
export interface ComposeDiagnostic {
    readonly message: string;
    /**
     * `[service, key]` inside a service and `[key]` outside: a Compose key that is not supported or is
     * wrong, such as `build` or `network_mode`, or the input file.
     */
    readonly path?: readonly string[];
}
````

## Referenced, not exported

```text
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

/** The one endpoint of a container resource; its default value is the `url` output. */
export type Listener<Protocol extends string> = Readonly<Record<'url', {
    readonly protocol: Protocol;
    readonly port: number;
    readonly hostPort?: number;
}>>;

export type Derived = keyof typeof derived;

type Described<Extra extends string, Protocol extends string> = Omit<ReturnType<typeof container<Extra | Derived, Listener<Protocol>>>, 'isolation'>;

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
 * The outputs every specialized resource derives from its published address, next to its own; a
 * technology cannot declare them.
 */
export declare const derived: {
    host: (address: Address) => string;
    port: (address: Address) => string;
    address: (address: Address) => string;
};

/** Named string outputs for each service. */
export type Services = Readonly<Record<string, Readonly<Record<string, string>>>>;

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

/** A document as a store holds it, with its identity in `_id`. */
export type Document = Readonly<Record<string, unknown>>;

/** The values a filter can compare with equality. */
export type FilterValue = string | number | boolean | null;

/** Standard Schemas by collection name, to type and validate what a document client reads and inserts. */
export type DocumentSchemas = Readonly<Record<string, StandardSchemaV1>>;

/** Equality on top-level fields, with a scalar or one of the identities of the driver. */
export type DocumentFilter<Id = never> = Readonly<Record<string, FilterValue | Id>>;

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

/** The optional SQL capability of a relational driver. */
export interface SqlDriver<Rows extends SqlRows = SqlRows> extends RelationalDriver {
    readonly sqlRows: Rows;
    connect(outputs: Readonly<Record<string, string>>, options: {
        readonly signal: AbortSignal;
    }): Promise<SqlConnection>;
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

/**
 * The base of every error that Tinfra exports, with a stable machine-readable code and an optional
 * original cause. Recognize one with `TinfraError.is`, or with `is` of its class.
 *
 * @remarks Codes of the environment include `resource_failed`, `dependency_cycle`, `timeout`,
 * `unknown_binding`, `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`,
 * `missing_resource`, `missing_schema`, `migration_failed`, `missing_output`,
 * `isolation_unsupported`, `missing_binary`, `expectation_failed`, `invalid_network`,
 * `network_busy`, `scenario_failed`, `fragile`, `neither_order`, `operation_crashed` and
 * `unreachable_address`. Protocol,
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

/** How long a private copy of a resource lives: for one test, or for every test of one file. */
export type IsolationScope = 'suite' | 'test';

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

/** What a resource can wait for without reading its outputs; see {@link Resource.dependsOn}. */
export type Dependency = Handle | Resource;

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

export type ReadyLeaf = Extract<Ready, {
    readonly type: string;
}>;

/** Source resolution and interpolation settings. */
export interface SourceOptions {
    /** Directory for relative input paths. */
    readonly cwd?: string;
    /** Explicit variables, taking precedence over the project .env file. */
    readonly env?: Readonly<Record<string, string>>;
}

/** `x-tinfra` hints a service carries because Compose cannot say them. */
export interface ServiceHints {
    /** Where the schema of a database service comes from (reserved; read by `tinfra introspect`). */
    readonly schema?: string;
    /** Where the HTTP contract of a service is discovered (reserved). */
    readonly source?: string;
}
```
