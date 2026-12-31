import { checkEndpointMetadata } from '..';
import { lacking } from '../providers';
import type { Dependency, Input, Resource } from '..';
import type {
  JobConfig,
  PortReady,
  ProcessConfig,
  ServiceObserver,
  ServiceOptions,
  SocketReady,
  StartedReady,
} from './model';
import { checkListen, invalidListen, wantsPort } from './port';
import { jobProvider, portInput, processProvider, startedProvider } from './provider';
import { socketProvider } from './socket';

/**
 * A local process that Tinfra starts for the session and stops afterwards, together with the
 * processes it started (it runs in its own process group).
 *
 * Either the process prints `TINFRA_READY http://127.0.0.1:<port>`, Tinfra fills `{port}` with a
 * free port, or `listen` says how the process takes its port.
 * Tinfra probes the URL and exposes it as `url`. With `ready: { type: 'started' }` there is no port
 * or `url`. A free-port check cannot reserve the port until the process binds it.
 *
 * @param options - Command, working directory, environment and readiness.
 * @returns A resource with the output `url`, `socket` with `socket`, or `log` only with `started`. Put references in `env` to
 * start after other resources.
 * @example
 * ```ts
 * service({
 *   command: ['go', 'run', '.'],
 *   cwd: './backend',
 *   env: { DATABASE_URL: ref(db, 'url') },
 *   ready: { type: 'http', path: '/health' },
 * });
 * service({
 *   command: ['uvicorn', 'app:app', '--port', '{port}'],
 *   ready: { type: 'http', path: '/health' },
 * });
 * service({
 *   command: ['node', 'server.js'],
 *   listen: { env: 'PORT' },
 *   ready: { type: 'http', path: '/health' },
 * });
 * ```
 */
export function service(
  options: ServiceOptions & { readonly ready: StartedReady; readonly endpoints?: never },
): Resource<{ log: string }, ProcessConfig> & {
  readonly endpoints?: never;
  readonly provider: { readonly ownership: 'owned' };
  readonly isolation?: never;
};
export function service(
  options: ServiceOptions & { readonly ready: SocketReady; readonly endpoints?: never },
): Resource<{ socket: string; log: string }, ProcessConfig> & {
  readonly endpoints?: never;
  readonly provider: { readonly ownership: 'owned' };
  readonly isolation?: never;
};
export function service<
  const E extends { readonly url: { readonly protocol: string } } | undefined = undefined,
>(
  options: ServiceOptions & {
    readonly ready: PortReady;
    readonly endpoints?: (E & { readonly [K in Exclude<keyof E, 'url'>]: never }) | undefined;
  },
): Omit<Resource<{ url: string; log: string }, ProcessConfig>, 'endpoints'> & {
  readonly endpoints: { readonly [K in keyof E & string]: E[K & keyof E] };
  readonly provider: { readonly ownership: 'owned' };
  readonly isolation?: never;
};
export function service(options: ServiceOptions) {
  return build(options);
}

/** Rejects what only JavaScript can still say about the port: the old option and the internal key. */
function checkRetired(options: ServiceOptions): void {
  if (Reflect.get(options, 'port') !== undefined)
    throw invalidListen('A service takes no `port`; use `listen: { port }`');
  if (Object.hasOwn(options.env ?? {}, portInput))
    throw invalidListen('`env` names a variable that no process can have');
}

/** The `listen` of a service, split into what its config keeps and the reference to resolve. */
function listening(options: ServiceOptions) {
  checkRetired(options);
  const { listen, ready } = options;
  if (listen === undefined) return undefined;
  checkListen(listen);
  if (ready.type !== 'http' && ready.type !== 'tcp')
    throw invalidListen('`listen` needs HTTP or TCP readiness');
  if (wantsPort(options.command)) throw invalidListen('`listen` cannot be combined with {port}');
  const { env, port } = listen;
  const config = {
    ...(env === undefined ? {} : { env }),
    ...(typeof port === 'number' ? { port } : {}),
  };
  return { config, referenced: typeof port === 'object' ? port : undefined };
}

function configOf(options: ServiceOptions, listen: ProcessConfig['listen']): ProcessConfig {
  return {
    cwd: options.cwd ?? process.cwd(),
    command: options.command,
    ready: options.ready,
    ...(options.files ? { files: options.files } : {}),
    ...(listen ? { listen } : {}),
    ...(options.observe ? { observe: options.observe } : {}),
  };
}

function build(options: ServiceOptions) {
  const listen = listening(options);
  const config = configOf(options, listen?.config);
  const provider = providerFor(options);
  // Only a service with a port has an address to describe.
  const addresses = provider === processProvider ? ['url'] : [];
  checkEndpointMetadata(options.endpoints, addresses);
  return {
    kind: 'process',
    provider,
    config,
    inputs: { ...options.env, ...(listen?.referenced ? { [portInput]: listen.referenced } : {}) },
    ...(provider === processProvider ? { endpoints: options.endpoints ?? {} } : {}),
    ...(options.dependsOn ? { dependsOn: options.dependsOn } : {}),
    ...(options.requires
      ? { missing: () => lacking(options.requires ?? [], config.cwd, options.env) }
      : {}),
  };
}

/** The provider of the readiness a service declares; `files` only make sense with a socket. */
function providerFor(options: ServiceOptions) {
  const { type } = options.ready;
  if (options.files && type !== 'socket')
    throw new Error("`files` needs `ready: { type: 'socket' }`");
  if (type === 'started') return startedProvider;
  return type === 'socket' ? socketProvider : processProvider;
}

/** What {@link serviceWith} fixes for every service it creates. */
export interface ServiceDefaults {
  readonly cwd?: string;
  /** Merged under the `env` of each service; the service wins on a clash. */
  readonly env?: Readonly<Record<string, Input>>;
  readonly observe?: ServiceObserver;
  /** Added to the `dependsOn` of each service. */
  readonly dependsOn?: readonly Dependency[];
}

/**
 * A `service` with shared settings, for a project whose services have the same environment or
 * working directory.
 *
 * @param defaults - `cwd`, `env`, `observe` and `dependsOn` to apply to each service.
 * @returns A function with the signature of {@link service}.
 * @example
 * ```ts
 * const kena = serviceWith({ env: { INFISICAL_URL: ref(infisical, 'url') } });
 * kena({ command: ['./gateway'], ready: { type: 'tcp' }, listen: { port: 4000 } });
 * ```
 */
export function serviceWith(defaults: ServiceDefaults) {
  function configured(
    options: ServiceOptions & { readonly ready: StartedReady; readonly endpoints?: never },
  ): Resource<{ log: string }, ProcessConfig> & {
    readonly endpoints?: never;
    readonly provider: { readonly ownership: 'owned' };
    readonly isolation?: never;
  };
  function configured(
    options: ServiceOptions & { readonly ready: SocketReady; readonly endpoints?: never },
  ): Resource<{ socket: string; log: string }, ProcessConfig> & {
    readonly endpoints?: never;
    readonly provider: { readonly ownership: 'owned' };
    readonly isolation?: never;
  };
  function configured<
    const E extends { readonly url: { readonly protocol: string } } | undefined = undefined,
  >(
    options: ServiceOptions & {
      readonly ready: PortReady;
      readonly endpoints?: (E & { readonly [K in Exclude<keyof E, 'url'>]: never }) | undefined;
    },
  ): Omit<Resource<{ url: string; log: string }, ProcessConfig>, 'endpoints'> & {
    readonly endpoints: { readonly [K in keyof E & string]: E[K & keyof E] };
    readonly provider: { readonly ownership: 'owned' };
    readonly isolation?: never;
  };
  function configured(options: ServiceOptions) {
    const merged = {
      ...options,
      ...(defaults.cwd !== undefined && options.cwd === undefined ? { cwd: defaults.cwd } : {}),
      ...(defaults.observe !== undefined && options.observe === undefined
        ? { observe: defaults.observe }
        : {}),
      env: { ...defaults.env, ...options.env },
      ...(defaults.dependsOn || options.dependsOn
        ? { dependsOn: [...(defaults.dependsOn ?? []), ...(options.dependsOn ?? [])] }
        : {}),
    };
    return build(merged);
  }
  return configured;
}

export interface JobOptions {
  /** Executable and arguments; no shell is involved. */
  readonly command: readonly string[];
  /** Working directory; defaults to the current one. */
  readonly cwd?: string;
  /** Environment of the command; values may be references to other resources. */
  readonly env?: Readonly<Record<string, Input>>;
  /** Resources that must be ready before the command runs, besides the ones its `env` references. */
  readonly dependsOn?: readonly Dependency[];
  /** Watches the command's output line by line. */
  readonly observe?: ServiceObserver;
}

/**
 * A command that runs once, to completion, when the session starts it: migrations, a seed, a build.
 *
 * It is ready when the command exits 0, so what depends on it (through `ref(job, 'log')` or
 * `dependsOn`) starts afterwards. Any other end fails the session with the exit status and the end
 * of the output. The command stops with the session if it is still running.
 *
 * @param options - Command, working directory, environment and dependencies.
 * @returns A resource with the output `log`, the file with the command's output (see {@link logs}).
 * @example
 * ```ts
 * const t = tinfra
 *   .bind('db', postgres())
 *   .bind('migrated', ({ db }) => job({ command: ['./migrate', 'up'], env: { DATABASE_URL: ref(db, 'url') } }))
 *   .bind('api', ({ migrated }) =>
 *     service({ command: ['./api'], dependsOn: [migrated], listen: { port: 8080 }, ready: { type: 'tcp' } }));
 * ```
 */
export function job(options: JobOptions): Resource<{ log: string }, JobConfig> & {
  readonly endpoints?: never;
  readonly provider: { readonly ownership: 'owned' };
  readonly isolation?: never;
} {
  const config: JobConfig = {
    cwd: options.cwd ?? process.cwd(),
    command: options.command,
    ...(options.observe ? { observe: options.observe } : {}),
  };
  return {
    kind: 'job',
    provider: jobProvider,
    config,
    inputs: options.env ?? {},
    ...(options.dependsOn ? { dependsOn: options.dependsOn } : {}),
  };
}
