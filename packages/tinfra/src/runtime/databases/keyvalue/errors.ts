import type { StandardSchemaV1 } from '@standard-schema/spec';
import { TinfraError } from '../../errors';

/**
 * A message that could not be read as the schema of its subscription says, with code
 * `message_invalid`. Neither its message nor its `issues` quote what the publisher sent.
 */
export class MessageError extends TinfraError {
  /** Where the schema refused the value; absent when there is no refusal to report. */
  declare readonly issues?: readonly StandardSchemaV1.Issue[];

  constructor(
    readonly channel: string,
    problem: string,
    issues?: readonly StandardSchemaV1.Issue[],
  ) {
    super('message_invalid', `Message on channel ${channel} ${problem}`);
    if (issues) this.issues = issues;
  }
}
