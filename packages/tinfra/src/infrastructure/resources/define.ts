import { container } from '../../runtime/resources/providers';
import {
  documentSource,
  keyValueSource,
  relationalSchemaSource,
  runMigration,
} from '../../runtime/databases';
import type { ContainerOptions } from '../../runtime/resources/providers';
import type {
  DocumentDriver,
  KeyValueConnection,
  KeyValueDriver,
  KeyValueSource,
  RelationalDriver,
} from '../../runtime/databases';
import type { Isolation, Resource } from '../../runtime/resources';
import type { IsolationFact, Written } from './facts';
import { checkOverrides, checkPlacement, derived } from './overrides';
import type { ContainerBuild, ContainerOverrides } from './overrides';

export type { ContainerBuild, ContainerOverrides };

/**
 * The contract of a containerized technology: its defaults and a pure function from its own options.
 *
 * @typeParam Options - The options specific to the technology, all of them optional.
 * @typeParam Extra - Names of the derived outputs (for example `url`).
 * @typeParam Protocol - The protocol of the endpoint the server listens on.
 */
export interface ContainerResourceSpec<
  Options,
  Extra extends string,
  Protocol extends string = string,
> {
  /** Stable lowercase name, unique in the catalog. */
  readonly name: string;
  /** Image used unless the user overrides it; its tag must be pinned, never `latest`. */
  readonly defaultImage: string;
  /** Port the server listens on inside the image, unless the user overrides it. */
  readonly defaultPort: number;
  /** The protocol of that port, such as `postgres`; the resource declares it as the endpoint `url`. */
  readonly protocol: Protocol;
  /** Environment names the outputs depend on that `build` does not set; `container.env` cannot either. */
  readonly protectedEnv?: readonly string[];
  /**
   * Pure and deterministic: no I/O, the same result for the same arguments.
   *
   * @param options - The options of the technology.
   * @param port - The port the server is expected on; a probe that names a port uses this one.
   */
  build(options: Options | undefined, port: number): ContainerBuild<Extra>;
  /**
   * The database technology: lets Tinfra read the schema and open a typed client. Only databases a
   * resource starts offer it, so the client never reaches a borrowed database.
   */
  readonly relationalDriver?: RelationalDriver;
  /**
   * The key-value technology: lets Tinfra open a typed client of the keys. Only stores a resource
   * starts offer it, so the client never reaches a borrowed store. Not combined with `relationalDriver`.
   */
  readonly keyValueDriver?: KeyValueDriver;
  /**
   * The document technology: lets Tinfra open a typed client of the documents. Only databases a
   * resource starts offer it, so the client never reaches a borrowed database. Not combined with
   * the other drivers.
   */
  readonly documentDriver?: DocumentDriver;
  /**
   * Gives each test or test file a private copy of the resource, for `bind(..., { isolate })`.
   *
   * @param migrate - The migration command of the build, run once on the template of the session.
   * @returns The isolation port of the resource.
   */
  isolation?(migrate: readonly string[] | undefined): Isolation;
}

/** The one endpoint of a container resource; its default value is the `url` output. */
type Listener<Protocol extends string> = Readonly<
  Record<'url', { readonly protocol: Protocol; readonly port: number; readonly hostPort?: number }>
>;

type Derived = keyof typeof derived;

type Described<Extra extends string, Protocol extends string> = Omit<
  ReturnType<typeof container<Extra | Derived, Listener<Protocol>>>,
  'isolation' // A technology may isolate its copies, unlike a bare container: its spec says.
>;

/**
 * The function `defineContainerResource` returns: call it to describe the resource.
 *
 * @typeParam Offers - What the resource offers besides its outputs, such as its key-value client.
 */
export type ContainerResourceFactory<
  Options,
  Extra extends string,
  Offers = unknown,
  Protocol extends string = string,
> = ((
  options?: Options & { readonly container?: ContainerOverrides },
  // Offers first: its `store` is the precise one, so its signature is the one a call picks.
) => Offers & Described<Extra, Protocol>) & {
  readonly spec: ContainerResourceSpec<Options, Extra, Protocol>;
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

/** The optional database ports of a resource, as `ContainerResourceSpec` describes them. */
export type ResourceCapabilities = Pick<
  ContainerResourceSpec<never, string>,
  'relationalDriver' | 'keyValueDriver' | 'documentDriver' | 'isolation'
>;

/**
 * Adds to a resource what its drivers offer; the single rule of every resource factory.
 *
 * @param base - The resource without them.
 * @param capabilities - The drivers and isolation of the technology.
 * @param migrate - The migration command, run before introspection and on isolation templates.
 */
export function withCapabilities<R extends Resource>(
  base: R,
  capabilities: ResourceCapabilities,
  migrate: readonly string[] | undefined,
): R {
  const { relationalDriver, keyValueDriver, documentDriver } = capabilities;
  const isolated = capabilities.isolation
    ? { ...base, isolation: capabilities.isolation(migrate) }
    : base;
  const keyed = keyValueDriver ? { ...isolated, store: keyValueSource(keyValueDriver) } : isolated;
  const resource = documentDriver ? { ...keyed, documents: documentSource(documentDriver) } : keyed;
  if (!relationalDriver) return resource;
  return {
    ...resource,
    schema: relationalSchemaSource(relationalDriver, migrate === undefined ? {} : { migrate }),
  };
}

/** Runs the migration command on the host against the server that just became ready. */
function migrateOnReady(command: readonly string[]): NonNullable<ContainerOptions['afterReady']> {
  return async (outputs, { signal }) => {
    const url = outputs['url'];
    if (url === undefined) throw new Error('migrateOnStart needs the url output');
    await runMigration(command, url, signal);
  };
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
  const make = (options?: Options & { readonly container?: ContainerOverrides }) => {
    if (options) checkPlacement(spec.name, options);
    const over = options?.container ?? {};
    const own = spec.build(options, over.port ?? spec.defaultPort);
    const base = container({
      ...compose(spec, over, own),
      ...(own.migrate && own.migrateOnStart ? { afterReady: migrateOnReady(own.migrate) } : {}),
    });
    return withCapabilities(base, spec, own.migrate);
  };
  return Object.assign(make, { spec });
}
