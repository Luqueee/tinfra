import type { ContainerRuntime } from './containers';
import type { DatabasePreparation, KeyValueSource, SchemaSource } from '../databases';
import type { Handle, Input } from './outputs/input';
import type { Isolation, IsolationScope } from './isolation';

export type { BindingRef, Handle, Input, Ref, ResourceRef, Template } from './outputs/input';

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
  ready(options: { readonly signal: AbortSignal }): Promise<void>;
  /** Stops and removes what `acquire` created. Called once, in reverse acquisition order. */
  release(options: { readonly signal: AbortSignal }): Promise<void>;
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
  acquire(
    config: Config,
    inputs: Readonly<Record<string, string>>,
    context: AcquireContext,
  ): Promise<Lease<Outputs, View> & ([View] extends [object] ? { readonly view: View } : unknown)>;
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
export type DataClient<Client> = (
  outputs: Readonly<Record<string, string>>,
  context: { readonly signal: AbortSignal },
) => Promise<Client>;

/** A resource whose tests get a `client` without the binding asking for one. */
export interface DataResource<Client> {
  readonly dataClient: DataClient<Client>;
}

/**
 * The data client a resource offers by itself; a `client` of the binding replaces it, and `with`
 * asks the replacement for its own, so a borrowed one brings none.
 */
export type ImplicitClient<R> =
  R extends DataResource<infer C>
    ? { readonly client: C; readonly '~implicitClient'?: true }
    : unknown;

/** Something an environment needs, described: an immutable value, not a running thing. */
export interface Resource<
  Outputs extends Record<string, string> = Record<string, string>,
  Config = unknown,
  View = unknown,
> extends DatabasePreparation {
  readonly kind: string;
  /** A declared `View`, an object, needs a provider marked `local`, whose leases carry it. */
  readonly provider: Provider<Config, Outputs, View> &
    ([View] extends [object] ? { readonly local: true } : unknown);
  readonly config: Config;
  /** Values handed to the provider; a {@link Ref} (alone or inside a {@link Template}) makes this resource depend on another one. */
  readonly inputs: Readonly<Record<string, Input>>;
  /** The protocol spoken at the outputs that have a known one; client factories select by it. */
  readonly endpoints?: Readonly<Record<string, { readonly protocol: string }>>;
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
export interface Importer<
  Outputs extends Record<string, Record<string, string>> = Record<string, Record<string, string>>,
> {
  readonly resources: { readonly [K in keyof Outputs & string]: Resource<Outputs[K]> };
  /** Optional project-generation capability contributed by this resource adapter. */
  readonly generator?: GeneratorCapability;
}

/** Resources by name. The key is the identity used in plans, errors and session outputs. */
export type Environment = Readonly<Record<string, Resource>>;
