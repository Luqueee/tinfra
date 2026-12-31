/**
 * A key-value operation that failed in a way a test can tell apart by `code`.
 *
 * @remarks The message never quotes a value, a message or the connection URL.
 */
export class KeyValueError extends Error {
  constructor(
    readonly code: string,
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, options);
    this.name = 'KeyValueError';
  }
}

/** Where a message broke the schema of its subscription: a place, never what was found there. */
export interface MessageIssue {
  readonly path: string;
}

/** A message that could not be read as the schema of its subscription says. */
export class MessageError extends KeyValueError {
  constructor(
    readonly channel: string,
    readonly issues: readonly MessageIssue[],
    problem: string,
  ) {
    super('message_invalid', `Message on channel ${channel} ${problem}`);
  }
}
