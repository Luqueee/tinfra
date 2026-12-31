import { Data } from 'effect';
import { listedFailures, tagError, TinfraError } from '../errors';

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

export class ResourceFailure extends Data.TaggedError('ResourceFailure')<{
  readonly id: string;
  readonly phase: 'acquire' | 'ready' | 'release';
  readonly cause: unknown;
}> {}

/** Where a failed start records what could not be undone. */
interface Undo {
  /** Rejections already split into `cleanup`: one start shared by resources rejects each of them. */
  readonly split: Set<unknown>;
  readonly cleanup: ResourceFailure[];
}

/**
 * A start that failed. What the provider could not undo is listed as a release that failed, not
 * inside the failure, so it stays with the session even when this failure loses to another one.
 */
export function startFailure(
  id: string,
  phase: 'acquire' | 'ready',
  error: unknown,
  running: Undo,
) {
  const { split, cleanup } = running;
  const [cause, ...left] = listedFailures(error);
  if (!split.has(error))
    for (const failure of left)
      cleanup.push(new ResourceFailure({ id, phase: 'release', cause: failure }));
  if (left.length > 0) split.add(error);
  return new ResourceFailure({ id, phase, cause });
}

/** `error` as the failure of this start, unless it already is one, such as its deadline. */
export function asFailure(id: string, phase: 'acquire' | 'ready', running: Undo, error: unknown) {
  return error instanceof ResourceFailure ? error : startFailure(id, phase, error, running);
}
