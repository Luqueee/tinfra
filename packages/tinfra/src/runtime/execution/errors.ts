import { tagError, TinfraError } from '../errors';

/**
 * A resource failed while the session was running.
 *
 * `cause` is the original error from the provider. `cleanup` holds the failures of releasing what
 * had been acquired, so a failure never hides another. `id` is the key of the failing resource in
 * the environment and `phase` the step that failed: `acquire`, `ready` or `release`.
 */
export class ResourceError extends TinfraError {
  static {
    tagError(this, 'ResourceError');
  }

  declare readonly code: 'resource_failed';
  readonly cleanup: ResourceError[] = [];
  constructor(
    readonly id: string,
    readonly phase: 'acquire' | 'ready' | 'release',
    cause: unknown,
  ) {
    super('resource_failed', `Resource ${id} failed during ${phase}`, { cause });
    this.name = 'ResourceError';
  }
}
