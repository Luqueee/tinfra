import type { BuildSpec, ContainerSpec } from '../containers';
import type { Input } from '..';
import type { Ready } from './readiness';

/** Where a published container port is reachable from the test process. */
export interface Address {
  readonly host: string;
  readonly port: number;
}

interface ContainerCommon<Extra extends string> {
  /** Image pull policy for `image`; defaults to `missing`. Not allowed with `build`. */
  readonly pull?: ContainerSpec['pull'];
  /**
   * Container port to publish on 127.0.0.1; it becomes the `port` and `address` outputs. With
   * `network: 'host'` nothing is published: it is the port the container listens on at 127.0.0.1.
   */
  readonly port?: number;
  /**
   * Host port for `port`; requires `port` to be set.
   *
   * @remarks Pinned ports collide when sessions run together; random ports avoid this. Not
   * allowed with `network: 'host'`, where `port` is already the host's.
   */
  readonly hostPort?: number;
  /**
   * `host` runs the container in the network namespace of the host, for a process that must reach
   * a listener on the host's 127.0.0.1 or listen on a fixed host port. Absent, the container has
   * its own network and `port` is published on a random host port.
   *
   * @remarks Only on a Linux Docker engine, where the host is the machine; Docker Desktop's host
   * is a virtual machine. The container shares every host port, so concurrent sessions collide on
   * any fixed port it listens on.
   */
  readonly network?: 'host';
  /**
   * Host files or directories to mount, keyed by host path, with the container path each gets;
   * a container path ending in `:ro` mounts read-only. Both must be absolute, except that a
   * relative host path is resolved against the working directory. A host path that does not
   * exist fails the resource before the container is created: Docker would create it as a
   * root-owned directory.
   */
  readonly binds?: Readonly<Record<string, string>>;
  /**
   * Container paths that get an anonymous volume: writable storage that lives and dies with the
   * container, for an image that declares a data directory the project does not want to keep.
   */
  readonly volumes?: readonly string[];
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
  /** Readiness probe; defaults to TCP with a 30 second timeout. */
  readonly ready?: Ready;
  /**
   * Work to do once the probe passes and before anything depends on the container: migrations, a
   * seed. A failure fails the resource, with the container removed.
   */
  readonly afterReady?: (
    outputs: Readonly<Record<string, string>>,
    context: { readonly signal: AbortSignal },
  ) => Promise<void>;
  /** Extra outputs derived from the published address, such as a connection URL. */
  readonly expose?: Readonly<Record<Extra, (address: Address) => string>>;
}

/**
 * What a container resource runs: an image that exists, or one the project builds from its own
 * Dockerfile; exactly one of `image` and `build`.
 */
export type ContainerOptions<Extra extends string = string> = ContainerCommon<Extra> &
  (
    | {
        /** Image reference, pulled when it is not present. */
        readonly image: string;
        readonly build?: never;
      }
    | {
        /**
         * Builds the image from a Dockerfile before the container starts (see `BuildSpec`); a
         * relative `context` is resolved against the working directory. The build is not part of
         * the readiness timeout.
         */
        readonly build: BuildSpec;
        readonly image?: never;
      }
  );

/** The outputs of a container resource: the built-in ones plus the keys of `expose`. */
export type ContainerOutputs<Extra extends string = string> = {
  /** Where the published port is reachable. */
  readonly host: string;
  /** The published host port, as a string. */
  readonly port: string;
  /** `host:port`. */
  readonly address: string;
} & { readonly [K in Extra]: string };
