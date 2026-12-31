import { lacking } from '../providers';
import type { Dependency, Input, Ref, Requirement, Resource } from '..';
import type {
  JobConfig,
  PortReady,
  ProcessConfig,
  ServiceObserver,
  SocketReady,
  StartedReady,
} from './model';
import { checkListen, invalidListen, wantsPort } from './port';
import { jobProvider, portInput, processProvider, startedProvider } from './provider';
import { socketProvider } from './socket';

export interface ServiceOptions {
  /**
   * Executable and arguments; no shell is involved. Every `{port}` is replaced by a free loopback
   * port chosen for this run, and then the process does not need to announce one.
   */
  readonly command: readonly string[];
  /** Working directory; defaults to the current one. */
  readonly cwd?: string;
  /** Environment of the process; values may be references to other resources and are never rewritten. */
  readonly env?: Readonly<Record<string, Input>>;
  /**
   * How a process that does not take `{port}` gets its loopback port, for HTTP/TCP readiness. `env`
   * names the variable that receives it; without `port` it is a free one. `port` is a number
   * (1–65535) or a `ref` to the `port` of a {@link port} resource, which gives the same port to
   * whoever else needs it first; it must be free before the process starts, and another process can
   * bind it after the check. Cannot be combined with `{port}`, and `env` must not give the variable
   * another value.
   */
  readonly listen?:
    | { readonly env: string; readonly port?: number | Ref<'port'> }
    | { readonly env?: never; readonly port: number | Ref<'port'> };
  /**
   * Resources that must be ready before this one starts, besides the ones its `env` references.
   * Use it when the order matters but no value passes between them.
   */
  readonly dependsOn?: readonly Dependency[];
  /**
   * Executables the process needs on the host. Before any resource of the session starts, each one
   * is looked up in the `PATH` the process gets (its `env.PATH` when that is a literal string, else
   * this process's) and every missing one is reported at once, with its `hint`, as a
   * `TinfraError` with code `missing_binary`. A `bin` with a path separator is checked as a path.
   * `tinfra doctor` runs only this check. On Windows `PATHEXT` is honoured.
   */
  readonly requires?: readonly Requirement[];
  /**
   * Files written before the process starts, into a private directory that `{dir}` stands for in
   * `command`, `env`, the contents and the socket path, and that is removed when the process stops.
   * Names are relative to it; the files are readable by the owner only. Needs `ready: { type: 'socket' }`.
   */
  readonly files?: Readonly<Record<string, string>>;
  /**
   * Probe the announced or given URL (30 seconds by default), `started` for a process with no port,
   * or `socket` for one that listens on a Unix domain socket.
   */
  readonly ready: PortReady | StartedReady | SocketReady;
  /** Watches the process: its output line by line and the port it was given. */
  readonly observe?: ServiceObserver;
}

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
  options: ServiceOptions & { readonly ready: StartedReady },
): Resource<{ log: string }, ProcessConfig>;
export function service(
  options: ServiceOptions & { readonly ready: SocketReady },
): Resource<{ socket: string; log: string }, ProcessConfig>;
export function service(
  options: ServiceOptions & { readonly ready: PortReady },
): Resource<{ url: string; log: string }, ProcessConfig>;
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

function build(options: ServiceOptions) {
  const listen = listening(options);
  const config: ProcessConfig = {
    cwd: options.cwd ?? process.cwd(),
    command: options.command,
    ready: options.ready,
    ...(options.files ? { files: options.files } : {}),
    ...(listen ? { listen: listen.config } : {}),
    ...(options.observe ? { observe: options.observe } : {}),
  };
  const provider = providerFor(options);
  return {
    kind: 'process',
    provider,
    config,
    inputs: { ...options.env, ...(listen?.referenced ? { [portInput]: listen.referenced } : {}) },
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
    options: ServiceOptions & { readonly ready: StartedReady },
  ): Resource<{ log: string }, ProcessConfig>;
  function configured(
    options: ServiceOptions & { readonly ready: SocketReady },
  ): Resource<{ socket: string; log: string }, ProcessConfig>;
  function configured(
    options: ServiceOptions & { readonly ready: PortReady },
  ): Resource<{ url: string; log: string }, ProcessConfig>;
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
export function job(options: JobOptions): Resource<{ log: string }, JobConfig> {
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
