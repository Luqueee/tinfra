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
  'file-mismatch': 'Delete the component output and build it again.',
  'output-missing': 'Run `components.build` and check that the output is writable.',
  'archive-invalid': 'Pack the component again.',
} as const;

export type ComponentErrorCode = keyof typeof hints;

export interface ComponentErrorDetails {
  readonly component?: string;
  readonly file?: string;
  /** May hold a source's raw error; never copied into the message. */
  readonly cause?: unknown;
}

export class ComponentError extends Error {
  override readonly name = 'ComponentError';
  readonly code: ComponentErrorCode;
  readonly hint: string;
  readonly component?: string;
  readonly file?: string;

  constructor(code: ComponentErrorCode, message: string, details: ComponentErrorDetails = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.code = code;
    this.hint = hints[code];
    if (details.component !== undefined) this.component = details.component;
    if (details.file !== undefined) this.file = details.file;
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
