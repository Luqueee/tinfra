import type { BuildSpec, ContainerSpec } from '../containers';
import type { Input } from '..';
import type { Ready, ReadyLeaf } from './readiness/condition';

/** Where a published container port is reachable from the test process. */
export interface Address {
  readonly host: string;
  readonly port: number;
}

/**
 * The named endpoints of a container, each one an output. The shape of one is written here and not
 * named: a consumer's inferred type could not refer to a name this package does not export.
 */
export type Endpoints = Readonly<
  Record<
    string,
    {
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
    }
  >
>;

/** The names of the declared endpoints; none without them. */
type EndpointName<E> = E extends Endpoints ? keyof E & string : never;

/** The endpoint names an HTTP probe can use; a protocol known only as text is checked when run. */
type HttpEndpoint<E> = E extends Endpoints
  ? {
      [K in keyof E]: string extends E[K]['protocol']
        ? K
        : E[K]['protocol'] extends 'http' | 'https'
          ? K
          : never;
    }[keyof E] &
      string
  : never;

/** Readiness whose TCP and HTTP conditions, also inside groups, can name their endpoint. */
type ContainerReady<E> = Ready<
  | Exclude<ReadyLeaf, { readonly type: 'tcp' | 'http' }>
  | (Extract<ReadyLeaf, { type: 'tcp' }> & { readonly endpoint?: EndpointName<E> })
  | (Extract<ReadyLeaf, { type: 'http' }> & { readonly endpoint?: HttpEndpoint<E> })
>;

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
  readonly afterReady?: (
    outputs: Readonly<Record<string, string>>,
    context: { readonly signal: AbortSignal },
  ) => Promise<void>;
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
export type ContainerOptions<
  Extra extends string = string,
  E extends Endpoints | undefined = Endpoints | undefined,
> = ContainerCommon<Extra, E> &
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

/** The outputs of a container resource: one per endpoint and per key of `expose`. */
export type ContainerOutputs<
  Extra extends string = string,
  E extends Endpoints | undefined = undefined,
> = { readonly [K in EndpointName<E> | Extra]: string };
