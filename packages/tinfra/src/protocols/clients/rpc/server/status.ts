import { tagError, TinfraError } from '../../../../runtime/errors';

/** Fails a call with a gRPC status; throw it from a handler. */
export class GrpcStatusError extends TinfraError {
  static {
    tagError(this, 'GrpcStatusError');
  }

  declare readonly code: 'grpc_status';
  /** The gRPC status that the call ends with. */
  readonly status: { readonly code: number; readonly message: string };

  constructor(code: number, message: string) {
    super('grpc_status', message);
    this.name = 'GrpcStatusError';
    this.status = { code, message };
  }
}

/** The status a handler failure becomes: its own for `GrpcStatusError`, `INTERNAL` (13) otherwise. */
export function statusOf(error: unknown): { readonly code: number; readonly details: string } {
  if (GrpcStatusError.is(error)) return { code: error.status.code, details: error.status.message };
  return { code: 13, details: error instanceof Error ? error.message : String(error) };
}
