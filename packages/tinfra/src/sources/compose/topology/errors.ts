import { tagError, TinfraError } from '../../../runtime/errors';
import type { ComposeDiagnostic } from './model';

const describe = ({ path = [], message }: ComposeDiagnostic) =>
  [...(path.length > 1 ? [`service "${path[0]}"`, ...path.slice(1)] : path), message].join(': ');

/** A collection of problems in Compose inputs. */
export class ComposeError extends TinfraError {
  static {
    tagError(this, 'ComposeError');
  }

  declare readonly code: 'invalid_compose';
  /** Problems found while reading or validating the inputs. */
  readonly issues: readonly ComposeDiagnostic[];

  /**
   * Creates an error for all discovered problems.
   * @param issues - The problems to report.
   */
  constructor(issues: readonly ComposeDiagnostic[]) {
    super('invalid_compose', issues.map(describe).join('\n'));
    this.name = 'ComposeError';
    this.issues = issues;
  }
}
