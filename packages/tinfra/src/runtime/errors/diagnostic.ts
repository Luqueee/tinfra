type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** Why a check did not pass. */
export type CheckFinding =
  | { readonly verdict: 'incomplete'; readonly reason: string }
  | {
      readonly verdict: 'failed';
      readonly violations: readonly Readonly<Record<string, Json>>[];
    };

/**
 * What may leave the process about one error: the data `TinfraError.diagnose` returns. There is no
 * message, cause or stack in it, of Tinfra or of anyone else.
 */
export type Diagnostic = {
  readonly version: 1;
  readonly context: Readonly<Record<string, string>>;
  readonly causes: readonly Diagnostic[];
  readonly cleanup: readonly Diagnostic[];
  readonly truncated: boolean;
  /** The names of what was known and left out. */
  readonly omitted: readonly string[];
} & (
  | { readonly kind: 'tinfra'; readonly code: string }
  | {
      readonly kind: 'check';
      readonly code: string;
      readonly report: CheckFinding;
    }
  | { readonly kind: 'unknown'; readonly name?: string; readonly code?: string }
);
