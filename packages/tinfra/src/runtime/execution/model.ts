import type { Capabilities, ProgressEvent } from '../resources';

/** What the callback of `withSession` receives. */
export interface Session {
  /** Unique id of this session, also the `tinfra.session` label of the containers it created. */
  readonly id: string;
  /** The outputs of every resource, by resource name. */
  readonly outputs: Readonly<Record<string, Record<string, string>>>;
  /** Describes the isolated copies that still exist, such as the ones kept after a failed test. */
  kept(): Promise<readonly string[]>;
}

export interface SessionOptions {
  /** Cancels the session: what was acquired is released and `withSession` rejects with the reason. */
  readonly signal?: AbortSignal;
  /** How many resources of the same level start at once; default 4. */
  readonly concurrency?: number;
  /** Platform services providers may use, such as the container runtime. */
  readonly capabilities?: Capabilities;
  /**
   * One deadline for releasing everything, independent of failure or cancellation; default 60 000.
   * A positive integer, at most 2 147 483 647.
   */
  readonly cleanupTimeoutMs?: number;
  /** Called while resources are acquired, for example with the lines of an image build. */
  readonly onProgress?: (event: ProgressEvent) => void;
}
