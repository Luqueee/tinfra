import type { ReadyGroup, ReadyLeaf } from '../providers';
import type { Dependency, Input, Ref, Requirement } from '..';

/**
 * Readiness for a local process: TCP or HTTP on its loopback port, a line it printed, a probe of
 * yours, staying alive (`started`), or nested `all`/`any` groups of them. A command or an image
 * health check needs a container.
 */
export type PortReady =
  | Extract<ReadyLeaf, { readonly type: 'tcp' | 'http' | 'log' | 'probe' }>
  | ReadyGroup<
      Extract<ReadyLeaf, { readonly type: 'tcp' | 'http' | 'log' | 'probe' }> | StartedReady
    >;

/** Readiness for a service that never listens, such as a background worker. */
export interface StartedReady {
  readonly type: 'started';
  /** How long the process must stay alive to count as ready; defaults to 1000 ms. */
  readonly settleMs?: number;
}

/**
 * Readiness for a service that listens on a Unix domain socket: ready when a connection to `path`
 * succeeds. `{dir}` in `path` is the private directory of this run, so the path is free to choose.
 */
export interface SocketReady {
  readonly type: 'socket';
  readonly path: string;
  /** How long to wait for the socket; defaults to 30 seconds. */
  readonly timeoutMs?: number;
}

/** What a caller can watch of a service while it starts; callbacks must not throw. */
export interface ServiceObserver {
  /**
   * Each line the process prints on standard output or error. Giving it means the process's error
   * output is no longer shown on this process's own: the caller decides what to do with it.
   */
  readonly output?: (line: string) => void;
  /** The port chosen for `{port}` or given by `listen`, before the process starts. */
  readonly port?: (port: number) => void;
}

/** How to start a local process and when it counts as ready. */
export interface ProcessConfig {
  /** Working directory. */
  readonly cwd: string;
  /** Executable and arguments; no shell is involved. */
  readonly command: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** Files written into the private `{dir}` before the process starts; see `ServiceOptions.files`. */
  readonly files?: Readonly<Record<string, string>>;
  /**
   * Variable that receives the port and fixed loopback port (1–65535), for HTTP/TCP readiness. A
   * port given by reference is not here: it is known only when its resource is ready.
   */
  readonly listen?: { readonly env?: string; readonly port?: number };
  /** File that receives every line the process prints; set by the provider from the session. */
  readonly log?: string;
  /** When the process counts as ready; 30 seconds by default. */
  readonly ready: PortReady | StartedReady | SocketReady;
  readonly observe?: ServiceObserver;
}

/** How to run a command to completion. */
export type JobConfig = Omit<ProcessConfig, 'ready' | 'listen' | 'log'>;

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
   * What makes the process usable, 30 seconds by default: `tcp` or `http` on its loopback port, a
   * `log` line it prints, a `probe`, `all` or `any` of them, `started` for a process that only has
   * to stay alive, or `socket` for one that listens on a Unix domain socket. `url` needs `tcp`,
   * `http` or `listen`.
   */
  readonly ready: PortReady | StartedReady | SocketReady;
  /**
   * What is spoken at `url`, so that typed client factories can use it; `listen` alone says
   * nothing about it. Needs HTTP or TCP readiness.
   */
  readonly endpoints?: { readonly url: { readonly protocol: string } };
  /** Watches the process: its output line by line and the port it was given. */
  readonly observe?: ServiceObserver;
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

/** What `serviceWith` fixes for every service it creates. */
export interface ServiceDefaults {
  readonly cwd?: string;
  /** Merged under the `env` of each service; the service wins on a clash. */
  readonly env?: Readonly<Record<string, Input>>;
  readonly observe?: ServiceObserver;
  /** Added to the `dependsOn` of each service. */
  readonly dependsOn?: readonly Dependency[];
}
