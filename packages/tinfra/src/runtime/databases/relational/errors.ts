import { Data } from 'effect';
import type { ConstraintKind } from './spec/model';

/** A database operation failed; `cause` is the driver's own error. */
export class DatabaseError extends Data.TaggedError('DatabaseError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * A statement broke an integrity rule of the database, whatever the technology; nothing was stored.
 *
 * @remarks The message names the table and the rule, never a value or the connection URL; `cause`
 * keeps the native error.
 */
export class ConstraintViolation extends Error {
  readonly code = 'constraint_violation';

  /**
   * @param kind - The rule that was broken.
   * @param table - The table of the statement.
   * @param column - The column involved, when the database says which.
   * @param cause - The native error.
   */
  constructor(
    readonly kind: ConstraintKind,
    readonly table: string,
    readonly column: string | undefined,
    cause: unknown,
  ) {
    super(
      `Table ${table}: ${kind} constraint violated${column === undefined ? '' : ` (${column})`}`,
      {
        cause,
      },
    );
    this.name = 'ConstraintViolation';
  }
}

/**
 * A selection that must hold exactly one entry held none, or several.
 *
 * @remarks The message names the table or collection and the fields of the filter, never a value.
 */
export class CardinalityError extends Error {
  constructor(
    readonly code: 'no_match' | 'multiple_matches',
    message: string,
  ) {
    super(message);
    this.name = 'CardinalityError';
  }
}

/** What a database operation may fail with. */
export type DatabaseFailure = DatabaseError | ConstraintViolation | CardinalityError;
