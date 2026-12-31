import { container } from '../../runtime/resources/providers';
import {
  documentSource,
  keyValueSource,
  relationalSchemaSource,
  runMigration,
} from '../../runtime/databases';
import type {
  Address,
  ContainerOptions,
  ContainerOutputs,
  Ready,
} from '../../runtime/resources/providers';
import type {
  DocumentDriver,
  KeyValueConnection,
  KeyValueDriver,
  KeyValueSource,
  RelationalDriver,
} from '../../runtime/databases';
import type { Input, Isolation, Resource } from '../../runtime/resources';

/**
 * Options every container resource accepts next to its own; what the user passes wins over the
 * defaults of the technology.
 *
 * @remarks Only `ready.timeoutMs` can be changed: the readiness probe itself belongs to the technology.
 */
export interface ContainerOverrides {
  /** Image to run instead of the default one. */
  readonly image?: string;
  /** Image pull policy; defaults to `missing`. */
  readonly pull?: ContainerOptions['pull'];
  /** Port the server listens on inside the image, when it is not the default one. */
  readonly port?: number;
  /**
   * Host port to publish `port` on. By default a free one is chosen, which is what lets sessions
   * run in parallel; a fixed port collides when two sessions start at once.
   */
  readonly hostPort?: number;
  /** Extra environment, merged over the technology's; the user's value wins for a repeated key. */
  readonly env?: Readonly<Record<string, Input>>;
  /** Replaces the command of the image (and any command the technology sets). */
  readonly command?: readonly string[];
  /** Longer or shorter wait for the server to become ready. */
  readonly ready?: { readonly timeoutMs?: number };
}

/** What a technology contributes to its container: environment, command, readiness and outputs. */
export interface ContainerBuild<Extra extends string> {
  readonly env?: Readonly<Record<string, string>>;
  readonly command?: readonly string[];
  /** Command run on the host with DATABASE_URL (and its parts) before schema introspection. */
  readonly migrate?: readonly string[];
  /** Also run `migrate` once the server is ready, for a service that uses it as it is. */
  readonly migrateOnStart?: true;
  /** Mandatory: a resource is never handed to a test before it answers. */
  readonly ready: Ready;
  /** One function per extra output, from the published address. */
  readonly expose: Readonly<Record<Extra, (address: Address) => string>>;
}

/**
 * The contract of a containerized technology: its defaults and a pure function from its own options.
 *
 * @typeParam Options - The options specific to the technology, all of them optional.
 * @typeParam Extra - Names of the extra outputs (for example `url`).
 */
export interface ContainerResourceSpec<Options, Extra extends string> {
  /** Stable lowercase name, unique in the catalog. */
  readonly name: string;
  /** Image used unless the user overrides it; its tag must be pinned, never `latest`. */
  readonly defaultImage: string;
  /** Port the server listens on inside the image, unless the user overrides it. */
  readonly defaultPort: number;
  /** Names of the extra outputs; must match the keys of `build().expose`. */
  readonly outputs: readonly Extra[];
  /** Pure and deterministic: no I/O, the same result for the same options. */
  build(options?: Options): ContainerBuild<Extra>;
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

/**
 * The function `defineContainerResource` returns: call it to describe the resource.
 *
 * @typeParam Offers - What the resource offers besides its outputs, such as its key-value client.
 */
export type ContainerResourceFactory<Options, Extra extends string, Offers = unknown> = ((
  options?: Options & ContainerOverrides,
  // Offers first: its `store` is the precise one, so its signature is the one a call picks.
) => Offers & Resource<ContainerOutputs<Extra>>) & {
  readonly spec: ContainerResourceSpec<Options, Extra>;
};

/**
 * Applies the user's overrides over what the technology built: the single merge rule of every
 * container resource. Used by the factory and by `checkResourceSpec`.
 *
 * @param spec - The technology.
 * @param over - What the user passed.
 * @param own - What `spec.build` returned for the same options.
 * @returns The options of the container to describe.
 */
export function compose<Options, const Extra extends string>(
  spec: ContainerResourceSpec<Options, Extra>,
  over: ContainerOverrides,
  own: ContainerBuild<Extra>,
): ContainerOptions<Extra> {
  const command = over.command ?? own.command;
  return {
    ...(over.pull === undefined ? {} : { pull: over.pull }),
    image: over.image ?? spec.defaultImage,
    port: over.port ?? spec.defaultPort,
    ...(over.hostPort === undefined ? {} : { hostPort: over.hostPort }),
    env: { ...own.env, ...over.env },
    ...(command === undefined ? {} : { command }),
    ready: { ...own.ready, ...(over.ready?.timeoutMs === undefined ? {} : over.ready) },
    expose: own.expose,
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
 * Turns the spec of a technology into a resource factory that also accepts {@link ContainerOverrides}.
 *
 * @typeParam Options - The options specific to the technology.
 * @typeParam Extra - Names of the extra outputs.
 * @param spec - The technology: defaults, outputs and a pure `build`.
 * @returns A function from options to a `Resource`, carrying `spec` so conformance checks can read it.
 * @throws When an output is named `host`, `port` or `address` (reserved).
 * @remarks Merge rule, one for every technology: the user's value replaces the default; `env`
 * merges key by key. Run `checkResourceSpec` on every new spec.
 * @example
 * ```ts
 * export const redis = defineContainerResource({
 *   name: 'redis',
 *   defaultImage: 'redis:7',
 *   defaultPort: 6379,
 *   outputs: ['url'],
 *   build: () => ({
 *     ready: { type: 'exec', command: ['redis-cli', 'ping'] },
 *     expose: { url: ({ host, port }) => `redis://${host}:${port}` },
 *   }),
 * });
 * tinfra.bind('cache', redis({ image: 'redis:7.2', hostPort: 6380 }));
 * ```
 */
export function defineContainerResource<
  Options,
  const Extra extends string,
  Connection extends KeyValueConnection = KeyValueConnection,
>(
  spec: ContainerResourceSpec<Options, Extra> & {
    readonly keyValueDriver: KeyValueDriver<Connection>;
  },
): ContainerResourceFactory<Options, Extra, { readonly store: KeyValueSource<Connection> }>;
export function defineContainerResource<Options, const Extra extends string>(
  spec: ContainerResourceSpec<Options, Extra>,
): ContainerResourceFactory<Options, Extra>;
export function defineContainerResource<Options, const Extra extends string>(
  spec: ContainerResourceSpec<Options, Extra>,
): ContainerResourceFactory<Options, Extra> {
  const make = (options?: Options & ContainerOverrides) => {
    const own = spec.build(options);
    const base = container({
      ...compose(spec, options ?? {}, own),
      ...(own.migrate && own.migrateOnStart ? { afterReady: migrateOnReady(own.migrate) } : {}),
    });
    return withCapabilities(base, spec, own.migrate);
  };
  return Object.assign(make, { spec });
}
