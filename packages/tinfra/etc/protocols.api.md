# Public API: tinfra/protocols

<!-- Changes require maintainer review. -->

## Exports

````text
export * as grpc { bidiStream: bidiStream, bind: bind, bindGenerated: bindGenerated, client: client, clientStream: clientStream, handle: handle, serve: serve, serverStream: serverStream, status: status, unary: unary };

export * as http { bind: bind, bindGenerated: bindGenerated, client: createOperationClient, define: defineOperations, faults: httpFaults, jsonSchemas: jsonSchemas, merge: mergeOperations, transport: operationTransport };

export * as web { launch: launch };

export interface FaultArming extends CheckContext {
    /** Takes one injection from the budget; on `false` the fault applies nothing. */
    readonly admit: () => boolean;
}

/** One application of a fault. */
export type Injection<Seen = unknown> = {
    /** What was done and where, made of names and route templates only. */
    readonly label: string;
    /** What the fault observed, for the author's `verify`. */
    readonly seen: Seen;
} & ({
    /** It cut the submission's own connection, which also proves which one it reached. */
    readonly effect: 'cut';
    readonly submission: number;
} | {
    /**
     * `failed`: it failed a call. `held`: its delay still held one when the submission ended.
     * `applied`: neither, so it excuses nothing.
     */
    readonly effect: 'failed' | 'held' | 'applied';
    readonly submission: number | 'unproven';
});

export interface FaultReport<Seen = unknown> {
    readonly injections: readonly Injection<Seen>[];
    /** Why it cannot claim what it covers, such as a reused route without `when`: `incomplete`. */
    readonly uncovered?: string;
    /** The single faults a catalog derived from the calls it saw. */
    readonly found?: readonly Fault<Seen>[];
}

export interface ArmedFault<Seen = unknown> {
    /** Runs one submission, numbered from 0, so that injections can be attributed to it. */
    submit<T>(submission: number, run: () => Promise<T>): Promise<T>;
    report(): FaultReport<Seen>;
    /** Stops matching, settles what is pending and restores the route; rejects if it cannot. */
    release(): Promise<void>;
}

/** What a check needs from a fault, whatever disrupts and however. */
export interface Fault<Seen = unknown> {
    arm(arming: FaultArming): Promise<ArmedFault<Seen>>;
}

export declare class HttpStatusError extends TinfraError {
    readonly code: 'http_status';
    readonly response: Response;
    readonly data: unknown;
    constructor(response: Response, data?: unknown);
}

/**
 * Standard Schema validators over the JSON Schema 2020-12 `definitions` of a contract. The modules
 * that `tinfra generate` writes use it, so a project needs no validator of its own.
 */
export declare function jsonSchemas(definitions: Readonly<Record<string, unknown>>): {
    /** The validator of one definition. */
    schema: (name: string) => StandardSchemaV1<unknown, unknown>;
    /** The validator of an object of parameters, each one with its definition. */
    parameters: (properties: readonly (readonly [name: string, definition: string])[], required: readonly string[]) => StandardSchemaV1<unknown, unknown>;
};

/**
 * A managed client of `contract` on an `http` endpoint of the bound resource, `url` unless
 * `endpoint` names another one.
 */
export declare function bind<const TContract extends HttpContract, const TEndpoint extends string = never>(contract: TContract, options?: ManagedOptions<TEndpoint>): ((outputs: Readonly<Record<string, string>>) => Promise<HttpClient<TContract>>) & {
    endpoint: {
        readonly protocol: "http";
        readonly name?: NoInfer<TEndpoint>;
    };
    scoped: (client: HttpClient<TContract>, { signal }: {
        readonly signal: AbortSignal;
    }) => HttpClient<TContract>;
};

/**
 * A managed client of the contract that `tinfra generate` writes from the `source` of the binding,
 * so the configuration imports nothing generated. The test reads it as `unknown`; give it its type
 * with `HttpClient<typeof contract>`.
 */
export declare function bindGenerated<const TEndpoint extends string = never>(options?: ManagedOptions<TEndpoint>): ((outputs: Readonly<Record<string, string>>, context: {
    readonly binding: string;
    readonly outputRoot: string;
    readonly outputProject?: string;
}) => Promise<unknown>) & {
    endpoint: {
        readonly protocol: "http";
        readonly name?: NoInfer<TEndpoint>;
    };
    scoped: typeof viewOfGenerated;
};

export declare function createOperationClient<const TContract extends HttpContract>(options: HttpClientOptions & {
    readonly contract: TContract;
}): HttpClient<TContract>;

export declare function createOperationClient(options: HttpClientOptions & {
    readonly contract?: never;
}): HttpRawClient;

/** The raw interface of a client: no contract, same connection. */
export declare function operationTransport(client: object): HttpRawClient;

export interface HttpClientOptions {
    readonly baseUrl: string;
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

export type HttpRequestOptions = {
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
};

export type HttpOperationResult<TOperation> = TOperation extends {
    readonly responses: infer TResponses;
} ? {
    [TStatus in keyof TResponses]: StatusResult<TStatus, TResponses[TStatus]>;
}[keyof TResponses] : never;

/** What `exchange` saw: the response and how both sides of the contract held. */
export type HttpExchange = HttpResponseEvidence & {
    readonly requestValidation: 'valid' | 'skipped' | 'not-applicable';
    readonly responseValidation: {
        readonly ok: true;
        readonly data: unknown;
    } | {
        readonly ok: false;
        readonly error: HttpValidationError | HttpResponseParseError | HttpStatusError;
    };
};

export type Assertable<R extends {
    readonly status: number;
}> = R & {
    /** Returns this result narrowed to `status`, or throws naming both statuses. */
    readonly expectStatus: <S extends R['status']>(status: S) => Extract<R, {
        readonly status: S;
    }>;
};

/** Not callable: an operation named `then` stays a plain property. */
export interface HttpOperationHandle<TOperation extends HttpOperation> {
    /** Validated 2xx data; throws on anything else. */
    readonly call: (...args: CheckedArgs<OperationInput<TOperation>>) => Promise<OperationOutput<TOperation>>;
    /** Any declared status, validated. */
    readonly result: (...args: CheckedArgs<OperationInput<TOperation>>) => Promise<Assertable<HttpOperationResult<TOperation>>>;
    /** What was sent and received, without throwing on an unexpected response. */
    readonly exchange: (...args: ExchangeArgs<OperationInput<TOperation>>) => Promise<HttpExchange>;
}

/** One object with `call`, `result` and `exchange` per operation of the contract. */
export type HttpClient<TContract extends HttpContract = HttpContract> = {
    readonly [K in keyof TContract]: HttpOperationHandle<TContract[K]>;
};

/** Requests outside the contract, with the same origin, credentials and cancellation. */
export interface HttpRawClient {
    readonly get: (path: string, options?: HttpRequestOptions) => Promise<Response>;
    readonly request: (path: string, init?: RawRequestInit) => Promise<Response>;
}

export declare class HttpResponseParseError extends TinfraError {
    readonly code: 'http_parse';
    readonly response: Response;
    constructor(response: Response);
}

export declare class HttpValidationError extends TinfraError {
    readonly code: 'http_validation';
    readonly phase: 'request' | 'response';
    readonly issues: readonly StandardSchemaV1.Issue[];
    constructor(phase: 'request' | 'response', issues: readonly StandardSchemaV1.Issue[]);
}

/**
 * A managed client of a service descriptor, or of several under aliases, on an endpoint of the
 * bound resource that speaks `grpc`, `url` unless `endpoint` names another one.
 */
export declare function bind<const TService extends DescService | DescServices, const TEndpoint extends string = never>(service: TService, options: ManagedOptions<TEndpoint>): ((outputs: Readonly<Record<string, string>>) => Promise<GrpcServiceClient<TService>>) & {
    readonly endpoint: {
        readonly protocol: 'grpc';
        readonly name?: NoInfer<TEndpoint>;
    };
    readonly scoped: (client: GrpcServiceClient<TService>, context: {
        readonly signal: AbortSignal;
    }) => GrpcServiceClient<TService>;
};

/**
 * A managed client of the service that `tinfra generate` writes from the descriptor `source` of the
 * binding, so the configuration imports nothing generated. The project view types it.
 */
export declare function bindGenerated<const TService extends string, const TEndpoint extends string = never>(options: ManagedOptions<TEndpoint> & {
    readonly service: TService;
}): ((outputs: Readonly<Record<string, string>>, context: {
    readonly binding: string;
    readonly outputRoot: string;
    readonly outputProject?: string;
}) => Promise<{
    readonly '~grpcService'?: TService;
}>) & {
    readonly endpoint: {
        readonly protocol: 'grpc';
        readonly name?: NoInfer<TEndpoint>;
    };
    readonly scoped: (client: {
        readonly '~grpcService'?: TService;
    }, context: {
        readonly signal: AbortSignal;
    }) => {
        readonly '~grpcService'?: TService;
    };
};

/**
 * A client of the gRPC peer at `baseUrl` or `socketPath`, over one channel that disposing closes.
 * With `service` it has the operations of that service by local name, with `services` those of each
 * one under its alias, and with neither it binds the method descriptors you pass to `bind`.
 */
export declare function client<const S extends DescService>(options: GrpcClientOptions & {
    readonly service: S;
    readonly services?: never;
}): GrpcServiceClient<S>;

export declare function client<const S extends DescServices>(options: GrpcClientOptions & {
    readonly services: S;
    readonly service?: never;
}): GrpcServiceClient<S>;

export declare function client(options: GrpcClientOptions): GrpcClient;

export declare class UnaryCallError extends TinfraError {
    readonly result: UnaryResult<unknown>;
    readonly code: 'grpc_status';
    constructor(result: UnaryResult<unknown>);
}

/** A stream call ended with a status other than OK (or could not be completed). */
export declare class StreamCallError extends TinfraError {
    readonly status: {
        readonly code: number;
        readonly message: string;
    };
    readonly trailers: Readonly<Record<string, readonly (string | Uint8Array)[]>>;
    readonly code: 'grpc_status';
    constructor(status: {
        readonly code: number;
        readonly message: string;
    }, trailers?: Readonly<Record<string, readonly (string | Uint8Array)[]>>, cause?: unknown);
}

/** The gRPC status codes by name, so that reading one does not load the transport. */
export declare const status: {
    readonly OK: 0;
    readonly CANCELLED: 1;
    readonly UNKNOWN: 2;
    readonly INVALID_ARGUMENT: 3;
    readonly DEADLINE_EXCEEDED: 4;
    readonly NOT_FOUND: 5;
    readonly ALREADY_EXISTS: 6;
    readonly PERMISSION_DENIED: 7;
    readonly RESOURCE_EXHAUSTED: 8;
    readonly FAILED_PRECONDITION: 9;
    readonly ABORTED: 10;
    readonly OUT_OF_RANGE: 11;
    readonly UNIMPLEMENTED: 12;
    readonly INTERNAL: 13;
    readonly UNAVAILABLE: 14;
    readonly DATA_LOSS: 15;
    readonly UNAUTHENTICATED: 16;
};

export type Metadata = Readonly<Record<string, readonly (string | Uint8Array)[]>>;

export interface UnaryStatus {
    readonly code: number;
    readonly message: string;
}

/** Who ended a call on this side. Absent: its status says the rest. */
export type EndedBy = 'caller' | 'deadline';

/** What a unary call ended with. `expectCode` asserts the status and narrows. */
export type UnaryResult<T> = {
    readonly status: UnaryStatus;
    readonly headers: Metadata;
    readonly trailers: Metadata;
    /** The caller's signal cancelled the call, or its own deadline ran out. */
    readonly endedBy?: EndedBy;
    /** Throws `UnaryCallError` on another code; `OK` also needs a decoded message. */
    expectCode<C extends number>(code: C): [C] extends [0] ? Exclude<UnaryResult<T>, {
        readonly error: Error;
    }> : 0 extends C ? UnaryResult<T> : Extract<UnaryResult<T>, {
        readonly error: Error;
    }> & {
        readonly status: {
            readonly code: C;
        };
    };
} & ({
    readonly data: T;
} | {
    readonly error: Error;
    readonly data?: T;
    readonly decodeError?: Error;
});

export type GrpcClientOptions = {
    readonly baseUrl: string;
    readonly socketPath?: never;
    readonly security: ClientSecurity;
} | {
    readonly socketPath: string;
    readonly baseUrl?: never;
    readonly security: {
        readonly kind: 'insecure';
    };
};

/** How a stream ended; it carries what unary results carry. */
export interface StreamStatus {
    readonly status: UnaryStatus;
    readonly headers: Metadata;
    readonly trailers: Metadata;
    /** The caller cancelled the stream, or its own deadline ran out. */
    readonly endedBy?: EndedBy;
    /** Throws `StreamCallError` on another code. */
    expectCode<C extends number>(code: C): StreamStatus & {
        readonly status: {
            readonly code: C;
        };
    };
}

/** The messages of a server-streaming call; iterate once. A status other than OK throws `StreamCallError`. */
export interface ServerStream<O> extends StreamCall, AsyncIterable<O> {
}

/** A client-streaming call: send messages, then `finish()` for the single response. */
export interface ClientStream<I, O> extends StreamCall {
    /** Resolves when the transport has accepted the message. */
    send(message: I): Promise<void>;
    /** Half-closes the call and resolves with the response, or throws `StreamCallError`. */
    finish(): Promise<O>;
}

/** A bidirectional call: `send`, iterate the replies once, and `end()` to half-close. */
export interface BidiStream<I, O> extends StreamCall, AsyncIterable<O> {
    send(message: I): Promise<void>;
    /** Half-closes the sending side and resolves when it has been flushed. */
    end(): Promise<void>;
}

export interface BidiStreamMethod<I, O> {
    open(options?: StreamOptions): BidiStream<I, O>;
}

export interface GrpcClient extends AsyncDisposable {
    bind<M extends DescMethodUnary>(method: M): UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
    bind<M extends DescMethodServerStreaming>(method: M): ServerStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
    bind<M extends DescMethodClientStreaming>(method: M): ClientStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
    bind<M extends DescMethodBiDiStreaming>(method: M): BidiStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
}

/** Services to call over one channel, by the alias the client gives each one. */
export type DescServices = Readonly<Record<string, DescService>>;

/** The operations of one service by local name, or of several under their aliases. */
export type GrpcServiceClient<S extends DescService | DescServices> = (S extends DescService ? Operations<S> : {
    readonly [K in keyof S]: S[K] extends DescService ? Operations<S[K]> : never;
}) & AsyncDisposable;

/**
 * Finds a unary method of a descriptor registry and types its messages.
 *
 * @param registry - Where the service lives, for example `createFileRegistry(descriptorSet)`.
 * @param name - `package.Service/Method`, as on the wire.
 * @returns The method, ready for `client.bind` or `grpc.handle`; `I` and `O` are what you declare of the request and the reply.
 * @throws If the service or method does not exist, or the method is not unary.
 * @example
 * ```ts
 * const register = grpc.unary<{ name: string }, { accepted: boolean }>(registry, 'pkg.Registry/Register');
 * const { accepted } = await client.bind(register).call({ name: 'bot' });
 * ```
 */
export declare function unary<I extends object, O extends object>(registry: ServiceLookup, name: string): DescMethodUnary<GenMessage<Message & I>, GenMessage<Message & O>>;

/** Like {@link unary}, for a server-streaming method. */
export declare function serverStream<I extends object, O extends object>(registry: ServiceLookup, name: string): DescMethodServerStreaming<GenMessage<Message & I>, GenMessage<Message & O>>;

/** Like {@link unary}, for a client-streaming method. */
export declare function clientStream<I extends object, O extends object>(registry: ServiceLookup, name: string): DescMethodClientStreaming<GenMessage<Message & I>, GenMessage<Message & O>>;

/** Like {@link unary}, for a bidirectional-streaming method. */
export declare function bidiStream<I extends object, O extends object>(registry: ServiceLookup, name: string): DescMethodBiDiStreaming<GenMessage<Message & I>, GenMessage<Message & O>>;

/**
 * Pairs a method with the function that answers it. Pass the handlers to `grpc.serve`.
 *
 * @param method - A unary or streaming method descriptor.
 * @param run - Answers the call; throw `GrpcStatusError` to fail it with a status.
 * @returns The handler for `grpc.serve`.
 */
export declare function handle<M extends DescMethodUnary>(method: M, run: UnaryHandler<M>): Handler;

export declare function handle<M extends DescMethodServerStreaming>(method: M, run: ServerStreamHandler<M>): Handler;

export declare function handle<M extends DescMethodClientStreaming>(method: M, run: ClientStreamHandler<M>): Handler;

export declare function handle<M extends DescMethodBiDiStreaming>(method: M, run: BidiStreamHandler<M>): Handler;

/** What a handler knows about the call it answers. */
export interface CallContext {
    /** The request metadata the client sent. */
    readonly metadata: Metadata;
    /** Fecha límite real en milisegundos Unix, o Infinity si no hay plazo. */
    readonly deadline?: number;
    /** Aborts when the client cancels the call or the server closes. */
    readonly signal: AbortSignal;
}

/** Sends messages of a streaming response. */
export interface ServerWriter<TOutput> {
    /** Sends one message; resolves once it is written. */
    send(message: TOutput): Promise<void>;
}

/** A method with the function that answers it; build one with `grpc.handle`. */
export interface Handler {
    readonly method: DescMethod;
    readonly run: HandlerFunction;
}

/** One call the server received. `status` is set when the call ends. */
export interface RecordedCall {
    /** `package.Service/Method`. */
    readonly method: string;
    readonly metadata: Metadata;
    /** False when no handler was given and the server answered `UNIMPLEMENTED`. */
    readonly handled: boolean;
    status: UnaryStatus | undefined;
}

export interface GrpcServer extends AsyncDisposable {
    /** Origin to pass as `baseUrl` of `grpc.client` with an insecure security mode. */
    readonly address: string;
    /** Every call received so far, in arrival order. */
    readonly calls: readonly RecordedCall[];
    /** Resolves with the first call that satisfies `predicate` and has ended; rejects after `timeoutMs` (default 5000). */
    waitFor(predicate: (call: RecordedCall) => boolean, options?: {
        readonly timeoutMs?: number;
    }): Promise<RecordedCall>;
    /** Stops accepting calls, cancels the open ones and releases the port. */
    close(): Promise<void>;
}

export interface GrpcServeOptions {
    /** Port on 127.0.0.1; defaults to a free one. */
    readonly port?: number;
}

/**
 * Starts a gRPC server on 127.0.0.1 inside the test process, answering the given methods.
 * Methods of the same services without a handler answer `UNIMPLEMENTED` and are recorded.
 *
 * @param handlers - Handlers from `grpc.handle`; at least one.
 * @param options - Optional fixed port.
 * @returns The running server; `await using` closes it.
 * @example
 * ```ts
 * await using peer = await grpc.serve([grpc.handle(register, () => ({ accepted: true }))]);
 * await using client = grpc.client({ baseUrl: peer.address, security: { kind: 'insecure' }, service: Registry });
 * ```
 */
export declare function serve(handlers: readonly Handler[], options?: GrpcServeOptions): Promise<GrpcServer>;

/** Fails a call with a gRPC status; throw it from a handler. */
export declare class GrpcStatusError extends TinfraError {
    readonly code: 'grpc_status';
    /** The gRPC status that the call ends with. */
    readonly status: {
        readonly code: number;
        readonly message: string;
    };
    constructor(code: number, message: string);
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

/** What a driver may be asked to launch; it rejects what it does not support. */
export interface LaunchOptions {
    readonly browser?: 'chromium' | 'firefox' | 'webkit';
    readonly headless?: boolean;
}

/** What the log exposes: redacted, stamped, and with bodies only if the log was asked to keep them. */
export type WebEvent = RequestEvent | ResponseEvent | FailedEvent | PageErrorEvent;

/** What a context's browser was seen doing, oldest first. */
export interface RequestLog {
    /** Events discarded because the log was full. */
    readonly dropped: number;
    /** Every kept event. */
    events(): readonly WebEvent[];
    /** The kept requests that match, oldest first; empty when nothing does. */
    find(match?: RequestMatch): readonly RequestEvent[];
}

export interface WebClientPage<Element extends string> {
    fill(element: Element, value: string): Promise<void>;
    click(element: Element): Promise<void>;
    text(element: Element): Promise<string>;
}

export interface WebClient<Model> extends AsyncDisposable {
    open<Page extends keyof Model & string>(page: Page): Promise<WebClientPage<Elements<Model, Page>>>;
}

/** A browser started by `launch`. */
export interface LaunchedBrowser<Native = unknown> extends AsyncDisposable {
    readonly bodyCapabilities: WebDriver['bodyCapabilities'];
    /** A page in a context of its own; close it, or dispose it, when the test ends. */
    page(options: PageOptions): Promise<ObservedPage<Native>>;
    /** Idempotent; closes the contexts left open. */
    close(): Promise<void>;
}

/**
 * Starts a browser with a driver.
 *
 * @param driver - The browser technology, for example the result of an engine factory.
 * @param settings - Driver options and an abort signal.
 * @returns The browser; dispose it with `await using` or close it.
 * @throws The reason of `settings.signal` if it aborts before the browser is ready, with the
 * browser closed.
 * @example
 * ```ts
 * tinfra.value('browser', () => launch(driver), { scope: 'session' });
 * ```
 */
export declare function launch<Native>(driver: WebDriver<Native>, settings?: LaunchSettings): Promise<LaunchedBrowser<Native>>;

/** A page in a context of its own, with the log of what its browser sent. */
export interface ObservedPage<Native = unknown> extends AsyncDisposable {
    readonly bodyCapabilities: WebBrowser['bodyCapabilities'];
    /** The driver's own page object. */
    readonly native: Native;
    readonly requests: RequestLog;
    /** @param path - Resolved against the base URL, so `/users` keeps the origin and replaces the path. */
    goto(path: string, options?: {
        readonly signal?: AbortSignal;
    }): Promise<void>;
    locate(locator: Locator): WebElement;
    url(): string;
    /** Closes the page's context. Idempotent. */
    close(): Promise<void>;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface HttpInput {
    readonly path?: StandardSchemaV1;
    readonly query?: StandardSchemaV1;
    readonly headers?: StandardSchemaV1;
    readonly body?: StandardSchemaV1;
}

/** An executable HTTP operation: `{id}` route, located inputs and one schema per status. */
export interface HttpOperation {
    readonly method: HttpMethod;
    readonly path: string;
    readonly input?: HttpInput;
    /** `undefined` declares an empty body. */
    readonly responses: Readonly<Record<number, StandardSchemaV1 | undefined>>;
}

export type HttpContract = Readonly<Record<string, HttpOperation>>;

export declare function defineOperations<const TContract extends HttpContract>(contract: TContract): TContract;

/** Joins two contracts with disjoint operation IDs; an ID in both is rejected even when identical. */
export declare function mergeOperations<const A extends HttpContract, const B extends HttpContract>(first: A, second: B & Readonly<Record<SharedIds<A, B>, never>>): A & B;

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

export type WebContract = {
    readonly version: 1;
    readonly protocol: 'web';
    readonly pages: readonly Page[];
    readonly routeEvidence?: readonly RouteEvidence[];
    readonly routeAssociations?: readonly RouteAssociation[];
};

/**
 * The HTTP faults of a network. Nothing is broken until a fault is armed, by a check or by
 * `during`.
 *
 * @remarks Preview: its API may change in a minor version.
 * @example
 * const lost = httpFaults(net).loseReply({ method: 'POST', path: '/charges' }).once();
 * await lost.during(() => pay());
 */
export declare function httpFaults<Name extends string>(net: Network<Name>, options?: HttpFaultsOptions): HttpFaults<Name>;

/** A request as a `when` sees it. */
export interface FaultRequest<Body = unknown> {
    readonly method: string;
    /** Without its query. */
    readonly path: string;
    readonly query: URLSearchParams;
    /** Names in lower case. */
    readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
    /**
     * A copy of at most 1 MiB: parsed when it is JSON, text otherwise, `undefined` when there is
     * none. Reading a larger or compressed one throws, and nothing is broken.
     */
    readonly body: Body;
}

/** What a fault saw when it acted. */
export interface HttpFaultSeen {
    readonly fault: 'loseReply' | 'unreachable' | 'respond' | 'latency';
    readonly service: string;
    readonly method: string;
    /** Without its query. */
    readonly path: string;
    /** What the service answered before its reply was lost. */
    readonly upstreamStatus?: number;
    /** How many calls the fault selected, broken or not. */
    readonly matches: number;
}

/** One fault, ready for a check or for `during`. */
export interface HttpFault extends Fault<HttpFaultSeen> {
    /**
     * Breaks calls only while `run` runs.
     *
     * @returns What `run` returned; it rejects when the fault could not act as declared.
     */
    during<T>(run: () => T): Promise<Awaited<T>>;
}

/** The faults of one network. By itself, what `check.resilience` explores. */
export interface HttpFaults<Name extends string = string> extends Fault<HttpFaultSeen> {
    /** The service does the work and its reply never arrives. */
    loseReply<const Operation extends Route = never>(selector: HttpFaultSelector<Name, Operation> & {
        readonly status?: number;
    }): Choice;
    /** The call never reaches the service. */
    unreachable<const Operation extends Route = never>(selector: HttpFaultSelector<Name, Operation>): Choice;
    /** The network answers instead of the service. */
    respond<const Operation extends Route = never>(selector: HttpFaultSelector<Name, Operation> & {
        readonly status: number;
    }): Choice;
    /** The call waits before it reaches the service. */
    latency<const Operation extends Route = never>(selector: HttpFaultSelector<Name, Operation> & {
        readonly delayMs: number;
    }): Choice;
}

/** A document as a store holds it; an `_id` that the store generated is given back as a string. */
export type Document = Readonly<Record<string, unknown>>;

/** Equality on top-level fields; every field must match. */
export type DocumentFilter = Readonly<Record<string, FilterValue>>;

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

/** Standard Schemas by collection name, to type and validate what a document client reads and inserts. */
export type DocumentSchemas = Readonly<Record<string, StandardSchemaV1>>;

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

/**
 * A statement broke an integrity rule of the database, whatever the technology; nothing was stored.
 *
 * @remarks The message names the table and the rule, never a value or the connection URL; `cause`
 * keeps the native error.
 */
export declare class ConstraintViolation extends TinfraError {
    readonly kind: ConstraintKind;
    readonly table: string;
    readonly column: string | undefined;
    readonly code: 'constraint_violation';
    /**
     * @param kind - The rule that was broken.
     * @param table - The table of the statement.
     * @param column - The column involved, when the database says which.
     * @param cause - The native error.
     */
    constructor(kind: ConstraintKind, table: string, column: string | undefined, cause: unknown);
}

/** A parameterized query: the text never contains a value. */
export interface SqlQuery {
    readonly text: string;
    readonly values: readonly unknown[];
}

/** The kind of integrity rule a statement broke. */
export type ConstraintKind = 'unique' | 'foreignKey' | 'notNull' | 'check';

/** One table: its columns by name and the columns of its primary key, in key order. */
export interface TableSchema {
    readonly columns: Readonly<Record<string, ColumnSchema>>;
    readonly primaryKey: readonly string[];
}

/** The tables of a database by name; what introspection reads and generation writes. */
export type DatabaseSchema = Readonly<Record<string, TableSchema>>;

/**
 * The row type of a table: one property per column, `null` where the column is nullable.
 *
 * @typeParam T - A table of a {@link DatabaseSchema}, usually `typeof schema.users` of a generated file.
 */
export type Row<T extends TableSchema> = {
    readonly [K in keyof T['columns']]: T['columns'][K]['nullable'] extends true ? ValueOf<T['columns'][K]> | null : ValueOf<T['columns'][K]>;
};

/**
 * The values of an insert: columns that need one are required; nullable columns and columns with a
 * database default may be omitted; columns the database always generates are not accepted.
 */
export type Insert<T extends TableSchema> = {
    readonly [K in keyof T['columns'] as InsertMode<T['columns'][K]> extends 'required' ? K : never]: Row<T>[K];
} & {
    readonly [K in keyof T['columns'] as InsertMode<T['columns'][K]> extends 'optional' ? K : never]?: Row<T>[K];
};

/**
 * Equality filter of a table: columns and the value each must have (`null` matches `NULL`).
 * `json` and `bytes` columns cannot be compared and are not offered.
 */
export type Where<T extends TableSchema> = {
    readonly [K in keyof T['columns'] as T['columns'][K]['type'] extends Comparable ? K : never]?: Row<T>[K & keyof Row<T>];
};

/**
 * Whether `value` has the shape the table declares: every column present with a value of its type,
 * `null` only where it is nullable. A guard, not a conversion: it is how a client tells a row it
 * can trust from a stale schema.
 *
 * @param table - The table of the generated schema.
 * @param value - A row as the driver returned it.
 * @returns `true` when `value` is a `Row<T>`.
 */
export declare function isRow<T extends TableSchema>(table: T, value: unknown): value is Row<T>;
````

## Referenced, not exported

```text
/** What a check hands to each scenario, and what its faults may read about it. */
export interface CheckContext {
    readonly id: string;
    readonly signal: AbortSignal;
}

interface ManagedOptions<TEndpoint extends string> {
    readonly endpoint?: TEndpoint;
    readonly credentials?: HttpCredentials;
}

/** The same for a generated client, which the configuration knows only as `unknown`. */
declare function viewOfGenerated(client: unknown, context: {
    readonly signal: AbortSignal;
}): unknown;

export type CheckedOptions = HttpRequestOptions & {
    readonly validateRequest?: never;
};

export type SkipValidation = HttpRequestOptions & {
    readonly validateRequest: false;
};

type LocationInput<TInput> = {
    readonly [K in keyof TInput as TInput[K] extends StandardSchemaV1 ? undefined extends StandardSchemaV1.InferInput<TInput[K]> ? never : K : never]: TInput[K] extends StandardSchemaV1 ? StandardSchemaV1.InferInput<TInput[K]> : never;
} & {
    readonly [K in keyof TInput as TInput[K] extends StandardSchemaV1 ? undefined extends StandardSchemaV1.InferInput<TInput[K]> ? K : never : never]?: TInput[K] extends StandardSchemaV1 ? StandardSchemaV1.InferInput<TInput[K]> : never;
};

/** The locations that may be missing, which then say nothing about what a call needs. */
type UnsureLocation<TInput> = {
    readonly [K in keyof TInput]-?: {} extends Pick<TInput, K> ? K : never;
}[keyof TInput];

type DeclaredInput<TOperation> = TOperation extends {
    readonly input: infer TInput extends HttpInput;
} ? [UnsureLocation<TInput>] extends [never] ? {} extends LocationInput<TInput> ? LocationInput<TInput> | undefined : LocationInput<TInput> : never : undefined;

/** `undefined` for an operation without input, `never` for one whose type was widened. */
export type OperationInput<TOperation> = HttpOperation extends TOperation ? never : DeclaredInput<TOperation>;

export type CheckedArgs<I> = [I] extends [never] ? [input: never] : [I] extends [undefined] ? [options?: CheckedOptions] : undefined extends I ? [input?: I, options?: CheckedOptions] : [input: I, options?: CheckedOptions];

type InvalidInput<I> = Readonly<Partial<Record<keyof NonNullable<I>, unknown>>>;

export type ExchangeArgs<I> = CheckedArgs<I> | ([I] extends [undefined] ? never : [input: InvalidInput<I> | Extract<I, undefined>, options: SkipValidation]);

type SchemaOutput<TSchema> = TSchema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<TSchema> : undefined;

type StatusNumber<TStatus> = TStatus extends number ? TStatus : TStatus extends `${infer N extends number}` ? N : never;

export type OperationOutput<TOperation> = TOperation extends {
    readonly responses: infer TResponses;
} ? {
    [TStatus in keyof TResponses]: StatusNumber<TStatus> extends infer N extends number ? `${N}` extends `2${string}` ? SchemaOutput<TResponses[TStatus]> : never : never;
}[keyof TResponses] : never;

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

export type RawRequestInit = Omit<RequestInit, 'signal'> & HttpRequestOptions;

interface ManagedOptions<TEndpoint extends string> {
    readonly security: ClientSecurity;
    readonly endpoint?: TEndpoint;
}

export interface UnaryOptions {
    readonly metadata?: Metadata;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
}

export interface UnaryMethod<I, O> {
    call(input: I, options?: UnaryOptions): Promise<O>;
    result(input: I, options?: UnaryOptions): Promise<UnaryResult<O>>;
}

export type ClientSecurity = {
    readonly kind: 'insecure';
} | {
    readonly kind: 'tls';
    readonly ca?: string | Uint8Array;
    readonly cert?: string | Uint8Array;
    readonly key?: string | Uint8Array;
};

/** What a stream call accepts: call metadata, a signal that cancels it, and a deadline for the whole stream. */
export type StreamOptions = UnaryOptions;

interface StreamCall extends AsyncDisposable {
    /** Ends the call now. Whatever the transport reports afterwards for it is absorbed, never thrown. */
    cancel(): void;
    /** Settles, never rejects, when the call has ended, however it ended. */
    readonly done: Promise<StreamStatus>;
}

export interface ServerStreamMethod<I, O> {
    open(input: I, options?: StreamOptions): ServerStream<O>;
}

export interface ClientStreamMethod<I, O> {
    open(options?: StreamOptions): ClientStream<I, O>;
}

type Operation<M> = M extends DescMethodUnary ? UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>> : M extends DescMethodServerStreaming<DescMessage, infer O> ? ServerStreamMethod<MessageInitShape<M['input']>, MessageShape<O>> : M extends DescMethodClientStreaming ? ClientStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>> : M extends DescMethodBiDiStreaming ? BidiStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>> : never;

type Operations<S extends DescService> = {
    readonly [K in keyof S['method']]: Operation<S['method'][K]>;
};

/** Anything that finds a service by its full name: a `FileRegistry`, or a registry of generated code. */
export interface ServiceLookup {
    getService(typeName: string): DescService | undefined;
}

export type UnaryHandler<M extends DescMethodUnary> = (request: MessageShape<M['input']>, call: CallContext) => MessageInitShape<M['output']> | Promise<MessageInitShape<M['output']>>;

export type ServerStreamHandler<M extends DescMethodServerStreaming> = (request: MessageShape<M['input']>, stream: ServerWriter<MessageInitShape<M['output']>>, call: CallContext) => void | Promise<void>;

export type ClientStreamHandler<M extends DescMethodClientStreaming> = (requests: AsyncIterable<MessageShape<M['input']>>, call: CallContext) => MessageInitShape<M['output']> | Promise<MessageInitShape<M['output']>>;

export type BidiStreamHandler<M extends DescMethodBiDiStreaming> = (requests: AsyncIterable<MessageShape<M['input']>>, stream: ServerWriter<MessageInitShape<M['output']>>, call: CallContext) => void | Promise<void>;

/** A handler of any kind, as the server calls it. */
export type HandlerFunction = (...args: never[]) => unknown;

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

/** A body kept because the log was asked to, cut to its limit. */
export interface ObservedBody {
    readonly bytes: Uint8Array;
    /** The browser sent more bytes than the configured limit. */
    readonly truncated: boolean;
}

interface Stamp {
    /** Position in the order the log recorded events, starting at 1. */
    readonly seq: number;
    /** Direct observation of the browser, never an inference (spec §8.3). */
    readonly evidence: 'observed';
}

export interface RequestEvent extends Stamp, Omit<RawRequest, 'body'> {
    readonly body?: ObservedBody;
}

export interface ResponseEvent extends Stamp, Omit<RawResponse, 'body'> {
    readonly body?: ObservedBody;
}

export interface FailedEvent extends Stamp, RawFailure {
}

export interface PageErrorEvent extends Stamp, RawPageError {
}

/** What a request log keeps. */
export interface ObserveOptions {
    /** Most events kept; the oldest are discarded and counted in `dropped`. Defaults to 1000. */
    readonly capacity?: number;
    /** Keep bodies, cut to this many bytes. Bodies are not kept unless this is set. */
    readonly bodies?: {
        readonly maxBytes: number;
    };
}

/** Which requests {@link RequestLog.find} returns; every field given must match. */
export interface RequestMatch {
    /** Compared without regard to case. */
    readonly method?: string;
    /** A string must equal the whole URL. */
    readonly url?: string | RegExp;
    readonly resource?: ResourceKind;
}

type Elements<Model, Page extends keyof Model> = Model[Page] extends {
    readonly elements: infer E;
} ? keyof E & string : never;

/** What `launch` accepts: the driver's options and a signal that cancels the launch. */
export interface LaunchSettings extends LaunchOptions {
    readonly signal?: AbortSignal;
}

/** How to open a page. */
export interface PageOptions {
    /** Where relative navigation starts; every `goto` path is resolved against it. */
    readonly baseUrl: string;
    /** What the page's request log keeps. */
    readonly observe?: ObserveOptions;
}

type SharedIds<A, B> = string extends keyof A | keyof B ? never : keyof A & keyof B;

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
    readonly elements: readonly PageElement[];
};

/** What selects the calls of one operation, such as one declared with `http.define`. */
type Route = {
    readonly method: string;
    readonly path: string;
    readonly input?: {
        readonly path?: unknown;
        readonly query?: unknown;
        readonly headers?: unknown;
        readonly body?: StandardSchemaV1 | undefined;
    };
};

type FaultBody<Operation> = [Operation] extends [never] ? unknown : Operation extends {
    readonly input?: {
        readonly body?: infer Schema extends StandardSchemaV1 | undefined;
    };
} ? Schema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<Schema> : unknown : unknown;

/** Whether a fault may act on a request. Only `true` selects it. */
export type FaultWhen<Body = unknown> = (request: FaultRequest<Body>, context: CheckContext) => boolean;

export type HttpFaultsOptions = {
    /** Tells which calls belong to a scenario. Without it, only a network used once can be broken. */
    readonly when?: FaultWhen;
};

/** The calls to break: an operation of `http.define`, or a method and a path like `/orders/:id`. */
export type HttpFaultSelector<Name extends string = string, Operation = never> = ({
    readonly operation: Operation;
    readonly method?: never;
    readonly path?: never;
} | {
    readonly operation?: never;
    readonly method?: string;
    readonly path?: string;
}) & {
    /** Needed when the network has more than one service. */
    readonly service?: Name;
    /** Used instead of the `when` of `faults`. */
    readonly when?: FaultWhen<FaultBody<Operation>>;
};

/** A selected fault, which still needs how often it acts. */
type Choice = {
    /** Breaks the first call that qualifies, in each activation. */
    once(): HttpFault;
    /** Breaks every call that qualifies. */
    always(): HttpFault;
};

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

/** The values a filter can compare with equality. */
export type FilterValue = string | number | boolean | null;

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

/** No collection has a schema: the default of {@link DocumentClient}. */
export type NoSchemas = Readonly<Record<string, never>>;

type Output<C extends DocumentSchemas, K extends string> = K extends keyof C ? [C[K]] extends [never] ? Document : StandardSchemaV1.InferOutput<C[K]> : Document;

type Input<C extends DocumentSchemas, K extends string> = K extends keyof C ? [C[K]] extends [never] ? Document : StandardSchemaV1.InferInput<C[K]> : Document;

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

type ValueOf<C extends ColumnSchema> = {
    string: string;
    number: number;
    boolean: boolean;
    json: unknown;
    date: Date;
    bytes: Uint8Array;
}[C['type']];

type InsertMode<C extends ColumnSchema> = C extends {
    readonly generated: true;
} ? 'never' : C extends {
    readonly default: true;
} | {
    readonly nullable: true;
} ? 'optional' : 'required';

type Comparable = 'string' | 'number' | 'boolean' | 'date';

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
```
