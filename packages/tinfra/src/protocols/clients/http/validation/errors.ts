import type { StandardSchemaV1 } from '@standard-schema/spec';
import { tagError, TinfraError } from '../../../../runtime/errors';

export class HttpValidationError extends TinfraError {
  static {
    tagError(this, 'HttpValidationError');
  }

  declare readonly code: 'http_validation';
  readonly phase: 'request' | 'response';
  readonly issues: readonly StandardSchemaV1.Issue[];

  constructor(phase: 'request' | 'response', issues: readonly StandardSchemaV1.Issue[]) {
    super('http_validation', `HTTP ${phase} did not match its declared schema`);
    this.name = 'HttpValidationError';
    this.phase = phase;
    this.issues = issues;
  }
}
