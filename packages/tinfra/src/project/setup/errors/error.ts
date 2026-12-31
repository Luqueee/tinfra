import { tagError, TinfraError } from '../../../runtime/errors';

/**
 * How every tool of the kit fails: a stable `code` to branch on, a message that says what is wrong
 * and a hint that says what to change. The message is never a stack trace.
 */
export class ProjectError extends TinfraError {
  static {
    tagError(this, 'ProjectError');
  }

  readonly hint: string;

  constructor(code: string, message: string, hint: string, options?: { readonly cause?: unknown }) {
    super(code, message, options);
    this.name = 'ProjectError';
    this.hint = hint;
  }
}
