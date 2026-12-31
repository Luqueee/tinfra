# Public API: @tinfra/workspaces

<!-- Changes require maintainer review. -->

## Exports

````text
/**
 * Runs workspaces as Microsandbox microVMs on this machine. The microVM boots an existing OCI
 * image and maps its port to a free host loopback port, so the endpoint is a plain loopback URL
 * and nothing is exposed on the network. There is no fallback to Docker or a local process.
 *
 * Install `microsandbox` 0.8.7 next to Tinfra; it is loaded only when a workspace starts. The
 * host needs hardware virtualization (`/dev/kvm` on Linux). Every microVM is named with the
 * `tinfra-` prefix, so any a crash leaves behind can be found.
 *
 * @param options - Removal timeout.
 * @returns A runtime for {@link workspaces}.
 */
export declare function microsandbox(options?: MicrosandboxOptions): WorkspaceRuntime<MicrosandboxWorkspace>;

/** What a microVM needs to start one workspace: an OCI image, its command and its port. */
export interface MicrosandboxWorkspace {
    /** OCI image reference the microVM boots, such as `docker.io/library/busybox:1.36`. */
    readonly image: string;
    /** Port the service listens on inside the microVM; it is mapped to a free host loopback port. */
    readonly port: number;
    /** Command and arguments that replace the image's default command. */
    readonly command?: readonly string[];
    /** Environment variables of the microVM; they are stored with it, so they are not secret. */
    readonly env?: Readonly<Record<string, string>>;
    /** Virtual CPUs; the Microsandbox default when omitted. */
    readonly cpus?: number;
    /** Memory in MiB; the Microsandbox default when omitted. */
    readonly memoryMiB?: number;
}

export interface MicrosandboxOptions {
    /** Time in milliseconds to stop and remove a microVM; defaults to 30 000. */
    readonly removalTimeoutMs?: number;
}

/**
 * Runs workspaces in Nestlet microVMs, as machines of its TypeScript client.
 *
 * Install `nestlet` 0.3.0 next to Tinfra; it is loaded only when a workspace starts. The host
 * must serve machines (its `system` configuration) and offer the `nat` and `tcp_forward`
 * capabilities; otherwise starting a workspace fails with {@link NestletCapabilityError}.
 *
 * @param source - A Nestlet host to launch or the socket of one that is already running, or
 * the path of a JSON file holding the host's `executable`, `assets`, `backend`, `images` and
 * `system`; the file is read when the first workspace starts, not when the project loads.
 * @returns A runtime for {@link workspaces}.
 */
export declare function nestlet(source: NestletClientOptions | string): WorkspaceRuntime<NestletWorkspace>;

/** What Nestlet needs to start one workspace: image, command, guest port and environment. */
export interface NestletWorkspace {
    /** Image of the host's `images` configuration the machine boots. */
    readonly imageId: string;
    /** Command and arguments of the workload; the image's default command runs when omitted. */
    readonly argv?: readonly string[];
    /** Port the service listens on inside the machine; the host forwards it to its loopback. */
    readonly guestTcpPort: number;
    /** Environment variables of the workload; they travel in the request, so they are not secret. */
    readonly env?: Readonly<Record<string, string>>;
}

/** The host cannot start a workspace: it lacks a capability the forwarded port needs. */
export declare class NestletCapabilityError extends TinfraError {
    readonly code: 'unsupported_capability';
    readonly capability: 'nat' | 'tcp_forward';
    constructor(capability: 'nat' | 'tcp_forward');
}

/**
 * Runs workspaces as containers on the Docker engine of a host reached over SSH. The container
 * publishes its port on the host's loopback and an SSH tunnel forwards it to a free local port,
 * so the endpoint is a plain loopback URL and nothing is exposed on the network.
 *
 * It needs only the `ssh` command and key-based access that works without prompts: the host is
 * whatever `ssh <host>` resolves, so an alias, user and jump host from your SSH configuration all
 * apply. The user on the host must be able to run `docker`.
 *
 * @param host - What `ssh` takes as a destination, for example `deploy@lab.example` or an alias.
 * @param options - The ssh executable.
 * @returns A runtime for {@link workspaces}.
 */
export declare function sshDocker(host: string, options?: SshDockerOptions): WorkspaceRuntime<SshDockerWorkspace>;

/** What a Docker host needs to start one workspace: an image, its command, and its port. */
export interface SshDockerWorkspace {
    /** Image reference the host's Docker pulls and runs. */
    readonly image: string;
    /** Command and arguments that replace the image's default. */
    readonly command?: readonly string[];
    /** Port the service listens on inside the container. */
    readonly port: number;
    /** Environment variables of the container; they travel as arguments, so they are not secret. */
    readonly env?: Readonly<Record<string, string>>;
}

export interface SshDockerOptions {
    /** The ssh executable. Defaults to `ssh`. */
    readonly ssh?: string;
}

/** One check of the workspace runtime contract; run it from any test framework. */
export interface WorkspaceConformanceCheck {
    readonly name: string;
    run(): Promise<void>;
}

/**
 * The checks every {@link WorkspaceRuntime} must pass; a runtime is accepted when it does.
 *
 * @param runtime - The runtime under test, connected to a real or faithful environment.
 * @param options - A specification that starts a long-running workspace.
 * @returns Checks to register with the test framework you use.
 * @example
 * ```ts
 * for (const check of runWorkspaceRuntimeConformance(runtime, { spec }))
 *   it(check.name, () => check.run());
 * ```
 */
export declare function runWorkspaceRuntimeConformance<Spec>(runtime: WorkspaceRuntime<Spec>, options: WorkspaceConformanceOptions<Spec>): readonly WorkspaceConformanceCheck[];

/**
 * Where a running workspace serves HTTP, as an origin without path, query or credentials.
 * It is `https:` for any host, or `http:` only for a loopback address (`127.0.0.1`, `[::1]`).
 */
export interface WorkspaceEndpoint {
    readonly url: string;
}

/** One running workspace, owned by the Tinfra resource that acquired it. */
export interface WorkspaceInstance {
    /**
     * Rejects if the workspace dies after it was acquired; it never resolves. Leave it out when
     * the runtime cannot tell: Tinfra then learns of a death only through readiness or the tests.
     */
    readonly failed?: Promise<never>;
    /** Resolves with the forwarded endpoint. It does not wait for the application inside. */
    ready(options: {
        readonly signal: AbortSignal;
    }): Promise<WorkspaceEndpoint>;
    /** Stops and removes the workspace; rejects if removal could not be confirmed. */
    release(): Promise<void>;
}

/** A live link to a runtime, shared by every workspace of one Tinfra session. */
export interface WorkspaceConnection<Spec> {
    /** Starts one workspace; it must be released even if the signal aborts afterwards. */
    acquire(spec: Spec, options: {
        readonly signal: AbortSignal;
    }): Promise<WorkspaceInstance>;
    /** Closes the link once no workspace of the session needs it. */
    close(): Promise<void>;
}

/**
 * Where workspaces run: a microVM host, a sandbox service, a container platform.
 *
 * @typeParam Spec - What the runtime needs to start one workspace.
 */
export interface WorkspaceRuntime<Spec> {
    /** Human-readable runtime name, such as `nestlet`. */
    readonly kind: string;
    /** Opens a connection; Tinfra calls it once per session and shares the result. */
    connect(): Promise<WorkspaceConnection<Spec>>;
}

/** Options common to every runtime. */
export interface WorkspaceHttpOptions {
    /** HTTP path that must answer 2xx before the `url` output is published; defaults to `/`. */
    readonly readyPath?: string;
    /** Maximum time in milliseconds to acquire and become ready; defaults to 30 000. */
    readonly startupTimeoutMs?: number;
}

/** The static configuration a workspace resource carries. */
export interface WorkspaceConfig<Spec> {
    readonly spec: Spec;
    readonly readyPath: string;
    readonly startupTimeoutMs: number;
}

/** Declares workspaces for one runtime; each call is one HTTP service, exposed as its `url`. */
export type WorkspaceFactory<Spec> = (spec: Spec, options?: WorkspaceHttpOptions) => Resource<{
    url: string;
}, WorkspaceConfig<Spec>>;

/**
 * Hosts HTTP services in the workspaces of one runtime.
 *
 * Tinfra opens one connection per session, shares it between that session's workspaces and closes
 * it after the last release. Each workspace publishes `url` once its `readyPath` answers 2xx.
 *
 * @param runtime - Where the workspaces run; bring your own to add another environment.
 * @returns A factory whose results bind like any other resource.
 * @example
 * ```ts
 * const sandbox = workspaces(nestlet({ host }));
 * export default tinfra.bind('api', sandbox({ imageId: 'http', argv: ['/app'], guestTcpPort: 8080 }, { readyPath: '/health' }));
 * ```
 */
export declare function workspaces<Spec>(runtime: WorkspaceRuntime<Spec>): WorkspaceFactory<Spec>;
````

## Referenced, not exported

```text
/** What the runtime needs to start a workspace that stays up until released. */
export interface WorkspaceConformanceOptions<Spec> {
    readonly spec: Spec;
}
```
