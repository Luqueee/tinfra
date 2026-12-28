const hints = {
  'declaration-invalid': 'Fix the component declaration.',
  'lock-missing': 'Run `components.lock` and commit components.lock.',
  'lock-invalid': 'Restore components.lock, or delete it and lock again.',
  'lock-drift': 'Review the change, then run `components.lock` again.',
  'input-failed': 'Check that the source can deliver this artifact.',
  'license-missing': 'Declare the license and include every notice file.',
  'import-undeclared': 'Bundle the dependency into the component or declare the imported file.',
  'limit-exceeded': 'Reduce the number or size of the component files.',
  'manifest-invalid': 'Build the component again with a compatible Tinfra version.',
  'file-mismatch': 'Build the component again, or pull it again online if it came from the cache.',
  'output-missing': 'Run `components.build` and check that the output is writable.',
  'archive-invalid': 'Pack the component again.',
  'offline-missing': 'Run `cache.pull` online first, or use a source that is local.',
  'store-unavailable': 'Set TINFRA_CACHE_DIR to an absolute, writable directory.',
  'store-busy': 'Another process is using the entry; retry when it finishes.',
  'entry-missing': 'List the store to find the digest or `id@version`.',
  'entry-ambiguous': 'Name one entry by its digest.',
} as const;

export type ComponentErrorCode = keyof typeof hints;

export interface ComponentErrorDetails {
  readonly component?: string;
  readonly file?: string;
  /** Digests, with `entry-ambiguous`. */
  readonly matches?: readonly string[];
  /** May hold a source's raw error; never copied into the message. */
  readonly cause?: unknown;
}

export class ComponentError extends Error {
  override readonly name = 'ComponentError';
  readonly code: ComponentErrorCode;
  readonly hint: string;
  readonly component?: string;
  readonly file?: string;
  readonly matches?: readonly string[];

  constructor(code: ComponentErrorCode, message: string, details: ComponentErrorDetails = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.code = code;
    this.hint = hints[code];
    if (details.component !== undefined) this.component = details.component;
    if (details.file !== undefined) this.file = details.file;
    if (details.matches !== undefined) this.matches = details.matches;
  }
}

/** Builds an error whose message names the component and file. */
export function componentError(
  code: ComponentErrorCode,
  reason: string,
  details: ComponentErrorDetails = {},
): ComponentError {
  const { component, file } = details;
  const subject = [
    component === undefined ? undefined : `component "${component}"`,
    file === undefined ? undefined : `file "${file}"`,
  ].filter((part) => part !== undefined);
  const message = subject.length === 0 ? reason : `${reason} (${subject.join(', ')})`;
  return new ComponentError(code, message, details);
}
