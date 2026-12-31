import { tagError, TinfraError } from '../../runtime/errors';

const hints = {
  declaration_invalid: 'Fix the component declaration.',
  lock_missing: 'Run `components.lock` and commit components.lock.',
  lock_invalid: 'Restore components.lock, or delete it and lock again.',
  lock_drift: 'Review the change, then run `components.lock` again.',
  input_failed: 'Check that the source can deliver this artifact.',
  license_missing: 'Declare the license and include every notice file.',
  import_undeclared: 'Bundle the dependency into the component or declare the imported file.',
  limit_exceeded: 'Reduce the number or size of the component files.',
  manifest_invalid: 'Build the component again with a compatible Tinfra version.',
  file_mismatch: 'Build the component again, or pull it again online if it came from the cache.',
  output_missing: 'Run `components.build` and check that the output is writable.',
  archive_invalid: 'Pack the component again.',
  offline_missing: 'Run `cache.pull` online first, or use a source that is local.',
  store_unavailable: 'Set TINFRA_CACHE_DIR to an absolute, writable directory.',
  store_busy: 'Another process is using the entry; retry when it finishes.',
  entry_missing: 'List the store to find the digest or `id@version`.',
  entry_ambiguous: 'Name one entry by its digest.',
} as const;

export type ComponentErrorCode = keyof typeof hints;

export interface ComponentErrorDetails {
  readonly component?: string;
  readonly file?: string;
  /** Digests, with `entry_ambiguous`. */
  readonly matches?: readonly string[];
  /** May hold a source's raw error; never copied into the message. */
  readonly cause?: unknown;
}

export class ComponentError extends TinfraError {
  static {
    tagError(this, 'ComponentError');
  }

  override readonly name = 'ComponentError';
  declare readonly code: ComponentErrorCode;
  readonly hint: string;
  readonly component?: string;
  readonly file?: string;
  readonly matches?: readonly string[];

  constructor(code: ComponentErrorCode, message: string, details: ComponentErrorDetails = {}) {
    super(code, message, details.cause === undefined ? undefined : { cause: details.cause });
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
