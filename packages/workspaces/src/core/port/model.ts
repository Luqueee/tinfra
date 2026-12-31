import type { Resource } from 'tinfra';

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
  ready(options: { readonly signal: AbortSignal }): Promise<WorkspaceEndpoint>;
  /** Stops and removes the workspace; rejects if removal could not be confirmed. */
  release(): Promise<void>;
}

/** A live link to a runtime, shared by every workspace of one Tinfra session. */
export interface WorkspaceConnection<Spec> {
  /** Starts one workspace; it must be released even if the signal aborts afterwards. */
  acquire(spec: Spec, options: { readonly signal: AbortSignal }): Promise<WorkspaceInstance>;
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
export type WorkspaceFactory<Spec> = (
  spec: Spec,
  options?: WorkspaceHttpOptions,
) => Resource<{ url: string }, WorkspaceConfig<Spec>>;
