import { tagError, TinfraError } from '../../../../runtime/errors';
import type { UnaryResult } from './model';

export class UnaryCallError extends TinfraError {
  static {
    tagError(this, 'UnaryCallError');
  }

  declare readonly code: 'grpc_status';

  constructor(readonly result: UnaryResult<unknown>) {
    super('grpc_status', result.status.message, {
      cause: 'error' in result ? result.error : undefined,
    });
    this.name = 'UnaryCallError';
  }
}

/** A stream call ended with a status other than OK (or could not be completed). */
export class StreamCallError extends TinfraError {
  static {
    tagError(this, 'StreamCallError');
  }

  declare readonly code: 'grpc_status';

  constructor(
    readonly status: { readonly code: number; readonly message: string },
    readonly trailers: Readonly<Record<string, readonly (string | Uint8Array)[]>> = {},
    cause?: unknown,
  ) {
    super('grpc_status', status.message, { cause });
    this.name = 'StreamCallError';
  }
}
