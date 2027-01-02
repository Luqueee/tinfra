# Public API: tinfra/engines

<!-- Changes require maintainer review. -->

## Exports

````text
/** Daemon connection for the `api` transport. Without options the adapter honors DOCKER_HOST and the default socket. */
export interface ContainerConnection {
    /** Unix socket or named pipe of the daemon; use instead of `host`. */
    readonly socketPath?: string;
    /** Hostname of a remote daemon. */
    readonly host?: string;
    /** Port of a remote daemon. */
    readonly port?: number;
    /** Scheme for a remote daemon. */
    readonly protocol?: 'http' | 'https';
}

/**
 * The container platform capability backed by Docker.
 *
 * Register it with `tinfra.use(docker())`.
 * Nothing is loaded or contacted until the first container is started.
 *
 * @param options - How to talk to Docker: `via: 'cli'` (default) runs the `docker` binary and uses
 * your `docker login` credentials; `via: 'api'` uses the Engine API and loads `dockerode` on use.
 * `reaper: false` turns off the reaper described below.
 * @returns A {@link ContainerPlugin}: a container runtime that `tinfra.use` recognizes.
 * @throws If `via` names a transport that does not exist. The first container start rejects if the
 * reaper cannot start, usually because the Docker socket cannot be mounted.
 * @remarks The first container start also starts a small reaper container (`testcontainers/ryuk`,
 * with the Docker socket mounted) and registers this process with it. If the process ends for any
 * reason, `kill -9` included, the reaper removes every container this engine started, within
 * seconds. Use `reaper: false` where the socket cannot be mounted: only a clean exit then
 * releases the containers.
 * @example
 * ```ts
 * const t = tinfra.use(docker());                                   // CLI, no extra dependency
 * const viaApi = tinfra.use(docker({ via: 'api', connection: { socketPath: '/var/run/docker.sock' } }));
 * ```
 */
export declare function docker(options?: DockerOptions): ContainerPlugin;

/** `via` chooses how Tinfra talks to Docker; the platform is always Docker. */
export type DockerOptions = CliOptions | ApiOptions;

/**
 * The container platform capability backed by the Testcontainers library.
 *
 * Register it with `tinfra.use(testcontainers())`. It is a container engine of its own, next to
 * `docker()`: it loads `testcontainers` on the first operation, so
 * importing this package loads nothing and starting nothing happens until a resource asks.
 *
 * @returns A {@link ContainerPlugin}: a container runtime that `tinfra.use` recognizes.
 * @throws At the first operation, if the Tinfra installation is missing `testcontainers`.
 * @remarks Ports publish on 127.0.0.1 only. The library offers no way to ask for that, so the
 * engine sets it through members of `GenericContainer` that are `protected`; the SDK version is
 * pinned and a test fails if a newer one stops honouring it. Cancelling a start waits for the
 * library to finish and then removes whatever it created, found by a label of its own.
 * @example
 * ```ts
 * const t = tinfra.use(testcontainers()).bind('db', postgres());
 * ```
 */
export declare function testcontainers(): ContainerPlugin;

/**
 * A Playwright driver; the SDK and browser are loaded only at launch.
 * Aborting navigation closes the native page to stop it.
 */
export declare function playwright(): WebDriver;

/** A Chromium-only driver; the SDK and browser are loaded only at launch. */
export declare function puppeteer(): WebDriver;
````

## Referenced, not exported

```text
/** Default: runs the `docker` binary, no dependencies. */
interface CliOptions {
    readonly via?: 'cli';
    /** Path or name of the executable; default `docker`. */
    readonly binary?: string;
    readonly reaper?: boolean;
}

/** Docker Engine API through a socket; loads `dockerode` on use. */
interface ApiOptions {
    readonly via: 'api';
    /** Where the daemon is; default is `DOCKER_HOST` or the default socket. */
    readonly connection?: ContainerConnection;
    readonly reaper?: boolean;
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

/**
 * A container runtime that a project registers as the `containers` capability.
 *
 * It is still a {@link ContainerRuntime}, so it can also be used directly.
 */
export type ContainerPlugin = ContainerRuntime & {
    readonly capability: 'containers';
};
```
