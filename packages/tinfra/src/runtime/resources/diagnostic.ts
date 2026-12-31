import type { JsonValue } from '../../protocols/contracts/json-schema';

/** Why a check did not pass. */
export type CheckFinding =
  | { readonly verdict: 'incomplete'; readonly reason: string }
  | {
      readonly verdict: 'failed';
      readonly violations: readonly Readonly<Record<string, JsonValue>>[];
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
  | { readonly kind: 'check'; readonly code: string; readonly report: CheckFinding }
  | { readonly kind: 'unknown'; readonly name?: string; readonly code?: string }
);

/**
 * Remembers who called `entry`, and returns what makes an error point there. The trace of an error
 * made inside an Effect only shows Tinfra. Give it only failures that Tinfra made itself, never what
 * user code or a call threw. Call it before the first `await` of `entry`.
 */
export function blameCaller(entry: (...args: never[]) => unknown) {
  const called = { stack: '' };
  Error.captureStackTrace(called, entry);
  return <E extends Error>(error: E): E => {
    const frames = called.stack.split('\n').slice(1);
    error.stack = [`${error.name}: ${error.message}`, ...frames].join('\n');
    return error;
  };
}
