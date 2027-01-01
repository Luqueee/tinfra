import type {
  Host,
  MissingBinary,
  StartOptions,
  WebBindingMetadata,
} from '../../../runtime/environment';

export type { MissingBinary };

export interface ConsentNotice {
  readonly target: string;
  readonly limits: {
    readonly pages: number;
    readonly depth: number;
    readonly timeMs: number;
    readonly elements: number;
    readonly links: number;
  };
  readonly risks: string;
  readonly coverage: string;
}
export interface CommandOptions {
  readonly cwd?: string;
  readonly project?: string;
  readonly type?: string;
  readonly output?: string;
  readonly generate?: boolean;
  readonly runner?: 'vitest' | 'node:test' | 'bun:test';
  readonly files?: readonly string[];
  readonly only?: readonly string[];
  readonly signal?: AbortSignal;
  /**
   * Keeps the service logs and the test runner's output (`test.log`) of the session in
   * `dir/<run id>/` and the newest `keep` runs (default 10). The values of the environment
   * variables named in `redact` are replaced by `<NAME>` in every file written; values shorter
   * than 8 characters are not redacted.
   */
  readonly logs?: {
    readonly dir: string;
    readonly keep?: number;
    readonly redact?: readonly string[];
  };
  readonly onWebConsent?: (
    name: string,
    metadata: WebBindingMetadata,
    notice: ConsentNotice,
  ) => Promise<boolean>;
  readonly onProgress?: StartOptions['onProgress'];
  readonly onStart?: () => void;
  /** Called when the run accepts requests, with the outputs of what was started ahead of them. */
  readonly onReady?: (outputs: Readonly<Record<string, Readonly<Record<string, string>>>>) => void;
  readonly onWaitForKept?: (host: Pick<Host, 'kept'>, signal: AbortSignal) => Promise<void>;
  readonly onWarning?: (message: string) => void;
  readonly onOutput?: (stream: 'stdout' | 'stderr', chunk: string) => void;
}
export interface GeneratedProject {
  readonly project: string;
  readonly files: readonly string[];
}
export interface CheckedProject {
  readonly project: string;
  readonly stale: readonly string[];
  readonly unknown?: readonly string[];
}
