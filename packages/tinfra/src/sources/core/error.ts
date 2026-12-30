/** A framework source that could not be imported; `code` says why. */
export class SourceError extends Error {
  override readonly name = 'SourceError';

  constructor(
    readonly kind: 'express' | 'fastify' | 'fiber' | 'gin',
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
