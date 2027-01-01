import { container } from '../../runtime/resources/providers';
import { keyValueSource, relationalSchemaSource } from '../../runtime/databases';
import type { ContainerOptions } from '../../runtime/resources/providers';
import type {
  DatabasePreparation,
  DocumentDriver,
  KeyValueConnection,
  KeyValueDriver,
  KeyValueSource,
  RelationalDriver,
} from '../../runtime/databases';
import type { Resource } from '../../runtime/resources';
import type { IsolationFact, Written } from './facts';
import { dataClientOf } from './factory';
import type {
  ContainerResourceFactory,
  ContainerResourceSpec,
  DataOptions,
  Derived,
  DocumentResourceFactory,
  Listener,
  RelationalResourceFactory,
  ResourceCapabilities,
} from './factory';
import { checkOverrides, checkPlacement, derived, preparationOf } from './overrides';
import type { ContainerBuild, ContainerOverrides } from './overrides';

export type { ContainerBuild, ContainerOverrides };
export type {
  ContainerResourceFactory,
  ContainerResourceSpec,
  DocumentResourceFactory,
  RelationalResourceFactory,
  ResourceCapabilities,
};

/**
 * Applies the user's `container` option over what the technology built: the single merge rule of
 * every container resource. Used by the factory and by `checkResourceSpec`.
 *
 * @param spec - The technology.
 * @param over - What the user passed.
 * @param own - What `spec.build` returned for the same options and `over.port`.
 * @returns The options of the container to describe.
 * @throws If `over` would be dropped or contradicts the technology, or `own` derives a reserved output.
 */
export function compose<Options, const Extra extends string, const Protocol extends string>(
  spec: ContainerResourceSpec<Options, Extra, Protocol>,
  over: ContainerOverrides,
  own: ContainerBuild<Extra>,
): ContainerOptions<Extra | Derived, Listener<Protocol>> {
  checkOverrides(spec, over, own);
  const taken = Object.keys(derived).find((name) => Object.hasOwn(own.expose, name));
  if (taken) throw new Error(`Container output "${taken}" is reserved`);
  const {
    image,
    port = spec.defaultPort,
    hostPort,
    env,
    command = own.command,
    ready,
    ...rest
  } = over;
  const published = hostPort === undefined ? {} : { hostPort };
  return {
    ...rest,
    image: image ?? spec.defaultImage,
    endpoints: { url: { protocol: spec.protocol, port, ...published } },
    env: { ...own.env, ...env },
    ...(command === undefined ? {} : { command }),
    ready: { ...own.ready, ...(ready?.timeoutMs === undefined ? {} : ready) },
    expose: { ...own.expose, ...derived },
  };
}

/**
 * Adds to a resource what its drivers offer and how its database is prepared; the single rule of
 * every resource factory.
 *
 * @param base - The resource without them.
 * @param capabilities - The drivers and isolation of the technology.
 * @param preparation - Its migration and what is known about its data.
 * @param data - What the declaration says about its data, for the client tests receive.
 */
export function withCapabilities<R extends Resource>(
  base: R,
  capabilities: ResourceCapabilities,
  preparation: DatabasePreparation = {},
  data?: DataOptions,
): R {
  const { relationalDriver, keyValueDriver } = capabilities;
  const prepared = { ...base, ...preparation };
  const isolated = capabilities.isolation
    ? { ...prepared, isolation: capabilities.isolation() }
    : prepared;
  const keyed = keyValueDriver ? { ...isolated, store: keyValueSource(keyValueDriver) } : isolated;
  const dataClient = dataClientOf(capabilities, data);
  const resource = dataClient ? { ...keyed, dataClient } : keyed;
  if (!relationalDriver) return resource;
  return { ...resource, schema: relationalSchemaSource(relationalDriver) };
}

/**
 * Turns the spec of a technology into a resource factory. Its options are the technology's plus
 * `container`, the {@link ContainerOverrides} of how it runs.
 *
 * @typeParam Options - The options specific to the technology.
 * @typeParam Extra - Names of the derived outputs.
 * @param spec - The technology: defaults, endpoint protocol and a pure `build`.
 * @returns A function from options to a `Resource` with the outputs `url`, `host`, `port`,
 * `address` and those of `build().expose`, carrying `spec` so conformance checks can read it.
 * @throws When an output is named `host`, `port` or `address` (reserved), a container setting sits
 * next to the technology's options, or `container` would be dropped or contradicts them.
 * @remarks Merge rule, one for every technology: the user's value replaces the default; `env`
 * merges key by key, and cannot change what the technology owns. Run `checkResourceSpec` on every
 * new spec.
 * @example
 * ```ts
 * export const redis = defineContainerResource({
 *   name: 'redis',
 *   defaultImage: 'redis:7',
 *   defaultPort: 6379,
 *   protocol: 'redis',
 *   build: (_options, port) => ({
 *     ready: { type: 'exec', command: ['redis-cli', '-p', String(port), 'ping'] },
 *     expose: { url: ({ host, port }) => `redis://${host}:${port}` },
 *   }),
 * });
 * tinfra.bind('cache', redis({ container: { image: 'redis:7.2', hostPort: 6380 } }));
 * ```
 */
export function defineContainerResource<
  Options,
  const Extra extends string,
  const Protocol extends string,
  S = unknown,
  Connection extends KeyValueConnection = KeyValueConnection,
>(
  spec: Written<S, ContainerResourceSpec<never, string>> &
    ContainerResourceSpec<Options, Extra, Protocol> & {
      readonly keyValueDriver: KeyValueDriver<Connection>;
    },
): ContainerResourceFactory<
  Options,
  Extra,
  IsolationFact<S> & { readonly store: KeyValueSource<Connection> },
  Protocol
>;
export function defineContainerResource<
  Options,
  const Extra extends string,
  const Protocol extends string,
  Driver extends RelationalDriver,
  S = unknown,
>(
  spec: Written<S, ContainerResourceSpec<never, string>> &
    ContainerResourceSpec<Options, Extra, Protocol> & { readonly relationalDriver: Driver },
): RelationalResourceFactory<Options, Extra, IsolationFact<S>, Protocol, Driver>;
export function defineContainerResource<
  Options,
  const Extra extends string,
  const Protocol extends string,
  Driver extends DocumentDriver,
  S = unknown,
>(
  spec: Written<S, ContainerResourceSpec<never, string>> &
    ContainerResourceSpec<Options, Extra, Protocol> & { readonly documentDriver: Driver },
): DocumentResourceFactory<Options, Extra, IsolationFact<S>, Protocol, Driver>;
export function defineContainerResource<
  Options,
  const Extra extends string,
  const Protocol extends string,
  S = unknown,
>(
  spec: Written<S, ContainerResourceSpec<never, string>> &
    ContainerResourceSpec<Options, Extra, Protocol>,
): ContainerResourceFactory<Options, Extra, IsolationFact<S>, Protocol>;
export function defineContainerResource<
  Options,
  const Extra extends string,
  const Protocol extends string,
>(
  spec: ContainerResourceSpec<Options, Extra, Protocol>,
): ContainerResourceFactory<Options, Extra, unknown, Protocol> {
  const make = (options?: Options & { readonly container?: ContainerOverrides } & DataOptions) => {
    if (options) checkPlacement(spec.name, options);
    const over = options?.container ?? {};
    const own = spec.build(options, over.port ?? spec.defaultPort);
    const base = container(compose(spec, over, own));
    // The data options are Tinfra's, like `container`: each factory type says which ones it takes.
    return withCapabilities(base, spec, preparationOf(own, over.mounts), options);
  };
  return Object.assign(make, { spec });
}
