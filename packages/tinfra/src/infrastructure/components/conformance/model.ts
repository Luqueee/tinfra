import type { ComponentArtifact, ComponentRuntime } from '../model';

/** One check of a component conformance suite. */
export interface ComponentConformanceCheck {
  readonly name: string;
  /** Rejects when the source or the packed component breaks the contract. */
  run(): Promise<void>;
}

/** What the source under test must serve. */
export interface ComponentSourceConformanceOptions {
  readonly artifact: ComponentArtifact;
  /** The exact content of `artifact`. */
  readonly bytes: Uint8Array;
  /** An artifact the source does not have. */
  readonly missing: ComponentArtifact;
  /** Handed to the source; default: the working directory. */
  readonly cwd?: string;
}

/** The packed component under test and how to run it. */
export interface ComponentConformanceOptions {
  /** The descriptor written by `components.pack`; the archive is read from beside it. */
  readonly descriptor: string;
  /** Executable of each runtime; default: the one named so in `PATH`. */
  readonly runtimes?: Partial<Record<ComponentRuntime, string>>;
  /** Bound of one load; default 30000. */
  readonly timeoutMs?: number;
}
