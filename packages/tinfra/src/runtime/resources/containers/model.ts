import type { BuildOptions, BuildSpec } from './build';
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
  readonly mounts?: readonly (
    | {
        readonly type: 'bind';
        readonly source: string;
        readonly target: string;
        readonly readOnly?: boolean;
      }
    | { readonly type: 'volume'; readonly target: string }
  )[];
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

type Mount = NonNullable<ContainerSpec['mounts']>[number];

/** The mounts of a spec as engines take them: the binds, and the paths that get a volume. */
export function splitMounts({ mounts = [] }: Pick<ContainerSpec, 'mounts'>): {
  binds: Extract<Mount, { type: 'bind' }>[];
  volumes: string[];
} {
  return {
    binds: mounts.filter((mount) => mount.type === 'bind'),
    volumes: mounts.flatMap((mount) => (mount.type === 'volume' ? [mount.target] : [])),
  };
}

/** A bind as the Docker CLI and API write it: `source:target`, with `:ro` when read-only. */
export function bindString({ source, target, readOnly }: Extract<Mount, { type: 'bind' }>): string {
  return `${source}:${target}${readOnly ? ':ro' : ''}`;
}

/**
 * Validates requested host port mappings.
 *
 * @param spec - Container ports and requested host ports.
 * @returns Nothing when the mappings are valid.
 * @throws If a host port is invalid or its container port is not published, or ports are published
 * on the host network, which publishes nothing.
 */
export function validateHostPorts(spec: ContainerSpec): void {
  if (spec.network === 'host' && spec.ports.length > 0)
    throw new Error(
      'Ports cannot be published on the host network: the container listens on the host',
    );
  for (const [port, host] of Object.entries(spec.hostPorts ?? {})) {
    if (!spec.ports.includes(Number(port)) || String(Number(port)) !== port)
      throw new Error(`Host port ${host} refers to unpublished container port ${port}`);
    if (!Number.isInteger(host) || host < 1 || host > 65535)
      throw new Error(`Invalid host port ${host}: expected an integer from 1 to 65535`);
  }
}

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null
    ? Object.getOwnPropertyDescriptor(value, key)?.value
    : undefined;

/** The `State` of an engine's container inspection, as `RunningContainer.inspect` reports it. */
export function inspectedState(state: unknown) {
  const running = field(state, 'Running') === true;
  const reported = field(field(state, 'Health'), 'Status');
  const health = (['starting', 'healthy', 'unhealthy'] as const).find((name) => name === reported);
  const startedAt = field(state, 'StartedAt');
  return {
    running,
    ...(health ? { health } : {}),
    ...(typeof startedAt === 'string' ? { startedAt } : {}),
  };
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
  exec(
    command: readonly string[],
    options: { readonly signal: AbortSignal },
  ): Promise<{ exitCode: number; stdout: string }>;
  /**
   * What the container wrote to stdout and stderr so far.
   *
   * With `sinceStart`, a runtime must give all that was written since the last start of the
   * container, also what came before this call, and nothing written before that start: readiness
   * relies on it, so that a line of an earlier run cannot pass. The engine decides where that
   * start is, never the clock of the caller.
   */
  logs(options?: { readonly sinceStart?: boolean }): Promise<string>;
  /**
   * Whether the container still runs and, when its image has a health check, what that says. A
   * platform without it refuses `imageHealth` readiness and notices an exit only as failing probes.
   */
  inspect?(options: { readonly signal: AbortSignal }): Promise<{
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
  remove(options: { readonly signal: AbortSignal }): Promise<void>;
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
  run(spec: ContainerSpec, options: { readonly signal: AbortSignal }): Promise<RunningContainer>;
  /**
   * Builds the image of a Dockerfile and returns the reference to run. The reference is the same
   * for the same options (see `imageTag`), so a build whose context did not change is cached.
   *
   * @throws With the end of the builder's output when the build fails.
   */
  build(spec: BuildSpec, options: BuildOptions): Promise<string>;
  /** Lists container IDs matching the exact label, including stopped containers. */
  listByLabel(label: { readonly key: string; readonly value: string }): Promise<readonly string[]>;
  /** Lists the containers that carry the label `key`, stopped ones included, with its value on each. */
  list(key: string): Promise<readonly { readonly id: string; readonly value: string }[]>;
  /** Removes the containers by id; one that is already gone is not an error. */
  removeAll(ids: readonly string[], options: { readonly signal: AbortSignal }): Promise<void>;
}

export interface ContainerConformanceOptions {
  /** An image that provides `httpd` and `sleep`, such as busybox; default `busybox:1.36`. */
  readonly image?: string;
  /**
   * Restarts a container by its id, with the means of the platform. With it, the suite checks that
   * `logs({ sinceStart: true })` leaves the earlier run out.
   */
  readonly restart?: (id: string) => Promise<void>;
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
export type ContainerPlugin = ContainerRuntime & { readonly capability: 'containers' };
