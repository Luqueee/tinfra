/** An output of another binding, such as `ref('mongo', 'host')`. */
export interface Ref {
  readonly kind: 'ref';
  readonly binding: string;
  readonly output: string;
}

/** A value read from the environment of the process that runs the tests. It is never written down. */
export interface Secret {
  readonly kind: 'secret';
  readonly name: string;
}

/** A literal string, an output of another binding, or a secret. */
export type Value = string | Ref | Secret;

/**
 * When a binding counts as ready: the conditions of `tinfra` that JSON can say, or `all` or `any`
 * of several under a shared `timeoutMs`.
 */
export type Ready =
  | {
      readonly type: 'http';
      readonly path: string;
      /** Any 2xx when absent. */
      readonly status?: number;
      readonly timeoutMs?: number;
      /** A container endpoint; needed when several ports can answer. */
      readonly endpoint?: string;
    }
  | { readonly type: 'tcp'; readonly timeoutMs?: number; readonly endpoint?: string }
  | {
      readonly type: 'exec';
      readonly command: readonly string[];
      readonly timeoutMs?: number;
    }
  /** The health check of the image of a container reports healthy. */
  | { readonly type: 'imageHealth'; readonly timeoutMs?: number }
  | { readonly type: 'started'; readonly settleMs?: number }
  /** Every condition, waited for at once. */
  | {
      readonly all: readonly [Ready, ...Ready[]];
      readonly timeoutMs?: number;
      readonly any?: never;
    }
  /** The first condition that is met. */
  | {
      readonly any: readonly [Ready, ...Ready[]];
      readonly timeoutMs?: number;
      readonly all?: never;
    };

/** An image built from a Dockerfile; paths are relative to the project. */
export interface ImageBuild {
  readonly context: string;
  /** Relative to `context`. */
  readonly dockerfile?: string;
  readonly target?: string;
  readonly args?: Readonly<Record<string, string>>;
}

/** A generated typed web client; the browser driver is always an explicit choice. */
export interface WebClientSpec {
  readonly driver: 'playwright' | 'puppeteer';
}

/** A program the project starts itself. Its only output is `url`. */
export interface ServiceSpec {
  /** Working directory, relative to the project. */
  readonly cwd?: string;
  /**
   * How a program that does not take `{port}` in `command` gets its port: in the variable `env`,
   * on the fixed `port`, or both.
   */
  readonly listen?:
    | { readonly env: string; readonly port?: number }
    | { readonly env?: never; readonly port: number };
  /** Every `{port}` is replaced by a free port. */
  readonly command: readonly string[];
  readonly env?: Readonly<Record<string, Value>>;
  readonly ready: Ready;
  /** Selects a web driver for the generated test-scoped client; discovery supplies the model. */
  readonly webClient?: WebClientSpec;
}

/** A container from an image or from a Dockerfile of the project. */
export interface ContainerSpec {
  readonly image?: string;
  readonly build?: ImageBuild;
  /** What the container listens on; each name is an output. */
  readonly endpoints?: Readonly<
    Record<string, { readonly protocol: string; readonly port: number; readonly hostPort?: number }>
  >;
  readonly env?: Readonly<Record<string, Value>>;
  readonly command?: readonly string[];
  readonly ready?: Ready;
  /**
   * Outputs written as templates over `{host}`, `{port}` and `{address}` of the endpoint with the
   * same name, or of the only port. A name that is not an endpoint adds an output.
   */
  readonly expose?: Readonly<Record<string, string>>;
}

/** A database Tinfra has a resource for (`postgres`, `redis`). Its outputs are `url`, `host`, `port`, `address`. */
export interface DatabaseSpec {
  readonly engine: string;
  /** Overrides of the container the engine runs in. */
  readonly container?: { readonly image?: string };
  readonly database?: string;
  /** A private copy per test or per test file. */
  readonly isolate?: 'test' | 'suite';
}

/** One named thing the project needs running. */
export type Binding = { readonly name: string } & (
  | ({ readonly kind: 'service' } & ServiceSpec)
  | ({ readonly kind: 'container' } & ContainerSpec)
  | ({ readonly kind: 'database' } & DatabaseSpec)
);

/** The environment of a project as data. The agent fills it in; the kit validates and renders it. */
export interface Manifest {
  /** The format; `validate` and `write` refuse any other. */
  readonly version: 2;
  readonly bindings: readonly Binding[];
}

/** What is wrong with a manifest, and what to change. */
export interface Problem {
  readonly code: string;
  readonly message: string;
  readonly hint: string;
}
