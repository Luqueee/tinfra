/**
 * How every tool of the kit fails: a stable `code` to branch on, a message that says what is wrong
 * and a hint that says what to change. The message is never a stack trace.
 */
export class ProjectError extends Error {
  readonly code: string;
  readonly hint: string;

  constructor(code: string, message: string, hint: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'ProjectError';
    this.code = code;
    this.hint = hint;
  }
}
