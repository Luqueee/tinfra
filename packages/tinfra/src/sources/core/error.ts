import { tagError, TinfraError } from '../../runtime/errors';

/** A framework source that could not be imported; `code` says why. */
export class SourceError extends TinfraError {
  static {
    tagError(this, 'SourceError');
  }

  override readonly name = 'SourceError';

  constructor(
    // Open to the kind of a third-party adapter; the intersection keeps the four as suggestions.
    readonly kind: 'express' | 'fastify' | 'fiber' | 'gin' | (string & Record<never, never>),
    code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(code, message, options);
  }
}
