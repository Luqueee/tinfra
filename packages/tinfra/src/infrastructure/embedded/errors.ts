import { Data } from 'effect';

export class EmbeddedError extends Data.TaggedError('EmbeddedError')<{
  readonly reason:
    | 'manifest'
    | 'unknown-asset'
    | 'kind'
    | 'read'
    | 'integrity'
    | 'decode'
    | 'compile'
    | 'link'
    | 'start';
  readonly assetId?: string;
  readonly message: string;
  readonly cause?: unknown;
}> {}
