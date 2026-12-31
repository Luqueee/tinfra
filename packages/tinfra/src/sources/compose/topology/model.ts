/** One Compose file in memory: where it came from and its text. Inline fragments have no path. */
export interface ComposeFile {
  readonly name: string;
  readonly text: string;
}

/** `x-tinfra` hints a service carries because Compose cannot say them. */
export interface ServiceHints {
  /** Where the schema of a database service comes from (reserved; read by `tinfra introspect`). */
  readonly schema?: string;
  /** Where the HTTP contract of a service is discovered (reserved). */
  readonly source?: string;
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
