import type { Capabilities } from 'tinfra/adapters';
import type { Problem } from 'tinfra/project';

/** Options of {@link probe}. */
export interface ProbeOptions {
  /** Allows the probe to run what it lists. Without it, or an `allow` list that covers everything, nothing starts. */
  readonly confirm?: boolean;
  /**
   * Executables of services and images of containers that may run without `confirm`; a build is
   * `build:<context>`. The probe refuses unless every command it would run is in the list.
   */
  readonly allow?: readonly string[];
  /** Start only these bindings and what they need; by default all of them. */
  readonly only?: readonly string[];
  /** Hard limit in milliseconds; everything is stopped when it passes. Defaults to 120000. */
  readonly deadlineMs?: number;
  /** The project directory that relative paths of the manifest refer to; defaults to the working directory. */
  readonly root?: string;
  /** Where `secret()` values are read from; defaults to `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Where containers run; defaults to Docker through its command line. */
  readonly capabilities?: Capabilities;
}

/** What went wrong with one binding (`*` when it is the whole probe), what to change and the end of its output. */
export interface ProbeProblem extends Problem {
  readonly name: string;
  /** The last lines the program printed, with secret values replaced by `[redacted]`. */
  readonly logTail?: string;
}

/** What {@link probe} found. */
export type ProbeResult =
  | { readonly ok: true; readonly ready: readonly string[] }
  | { readonly ok: false; readonly problems: readonly ProbeProblem[] };
