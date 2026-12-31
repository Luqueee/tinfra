import type { Ready } from '../providers';

/** Readiness for a service that announces or is given a loopback port. */
export type PortReady = Exclude<Ready, { type: 'exec' }>;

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
  /** Probe after the process prints `TINFRA_READY <url>`, is given `{port}`, or uses `listen`; 30 seconds by default. */
  readonly ready: PortReady | StartedReady | SocketReady;
  readonly observe?: ServiceObserver;
}

/** How to run a command to completion. */
export type JobConfig = Omit<ProcessConfig, 'ready' | 'listen' | 'log'>;
