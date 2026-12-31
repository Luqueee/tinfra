import { Data } from 'effect';
import { tagError, TinfraError } from '../../../../runtime/errors';

export class DescriptorImportFailure extends Data.TaggedError('DescriptorImportFailure')<{
  readonly message: string;
  readonly cause: unknown;
}> {}

export class DescriptorImportError extends TinfraError {
  static {
    tagError(this, 'DescriptorImportError');
  }

  declare readonly code: 'invalid_descriptor';
  readonly _tag = 'DescriptorImportError';

  constructor(message: string, cause: unknown) {
    super('invalid_descriptor', message, { cause });
    this.name = 'DescriptorImportError';
  }
}
