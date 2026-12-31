import { Effect, Exit, Result } from 'effect';
import { combineFailures } from '../../../errors';
import { attempt, closeLifetime, run, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import type { State } from '../state';
import type { CloseOptions, Deadline, ScopeKind } from '../../types';
import type { ScopedPlan } from '../hosting';
import type { SessionOutputs } from '../../types';

export type Values = Map<string, unknown>;

/** The untyped half of a scope; `tinfra.ts` gives it its public type. */
export interface Open {
  readonly kind: ScopeKind;
  readonly state: State;
  readonly all: Values;
  readonly plan: ScopedPlan;
  readonly outputs: SessionOutputs;
  readonly names: readonly string[];
  readonly children: Set<Open>;
  readonly closing: boolean;
  fail(options: CloseOptions): void;
  /** `deadline` is that of a cleanup already under way, which this scope is part of. */
  close(options?: CloseOptions, deadline?: Deadline): Promise<void>;
}

export interface Parts {
  readonly kind: ScopeKind;
  readonly state: State;
  readonly all: Values;
  readonly plan: ScopedPlan;
  readonly outputs: SessionOutputs;
  readonly names: readonly string[];
  readonly lifetime: Lifetime;
  readonly parent?: Open;
}

/** Closes after `error`; what fails to close follows it and never replaces it. */
export async function closeFailed(error: unknown, close: () => Promise<unknown>): Promise<never> {
  await close().catch((cleanupError: unknown) => {
    throw combineFailures([error, cleanupError]);
  });
  throw error;
}

/** Releases the lifetime and fails with what could not be released. */
function released(lifetime: Lifetime) {
  return Effect.flatMap(closeLifetime(lifetime), (errors) =>
    errors.length
      ? Effect.fail(new SessionError({ cause: combineFailures(errors, 'Several cleanups failed') }))
      : Effect.void,
  );
}

/** Releases what a failed opening had taken; what fails to release follows the original failure. */
export function undoing<A, R>(lifetime: Lifetime, opening: Effect.Effect<A, SessionError, R>) {
  return opening.pipe(
    Effect.catch((failure) =>
      Effect.flatMap(closeLifetime(lifetime), (errors) =>
        Effect.fail(
          new SessionError({
            cause: errors.length ? combineFailures([failure.cause, ...errors]) : failure.cause,
          }),
        ),
      ),
    ),
    // An interrupt or a defect skips the above; closing twice releases nothing twice.
    Effect.onExit((exit) =>
      Exit.isFailure(exit) ? Effect.asVoid(closeLifetime(lifetime)) : Effect.void,
    ),
  );
}

/**
 * Runs an opening against `signal`. One that is stopped has released what it took when this rejects,
 * with the reason of the signal and then what `errors` collected.
 */
export function runOpening<A>(
  program: Effect.Effect<A, SessionError>,
  errors: readonly unknown[],
  signal: AbortSignal | undefined,
) {
  return run(program, signal).catch((error: unknown) => {
    if (!signal?.aborted) throw error;
    throw errors.length ? combineFailures([signal.reason, ...errors]) : signal.reason;
  });
}

/** Closes the children, which are independent of each other, then the scope itself. */
function release(children: ReadonlySet<Open>, lifetime: Lifetime) {
  return Effect.gen(function* () {
    yield* Effect.forEach(
      [...children],
      (child) => {
        // Whoever is already closing a child gets its failure; here it is only waited for.
        const reported = child.closing;
        const closed = attempt(() => child.close(undefined, lifetime.deadline));
        return Effect.result(closed).pipe(
          Effect.tap((result) =>
            Effect.sync(() => {
              if (Result.isFailure(result) && !reported) lifetime.errors.push(result.failure.cause);
            }),
          ),
        );
      },
      { concurrency: 'unbounded', discard: true },
    );
    yield* released(lifetime);
  });
}

export function assemble(parts: Parts): Open {
  const children = new Set<Open>();
  let closed: Promise<void> | undefined;
  const open: Open = {
    kind: parts.kind,
    state: parts.state,
    all: parts.all,
    plan: parts.plan,
    outputs: parts.outputs,
    names: parts.names,
    children,
    get closing() {
      return closed !== undefined;
    },
    fail(options) {
      parts.lifetime.failed = options;
      parts.parent?.fail(options);
    },
    close(options, deadline) {
      if (options?.failed) open.fail(options);
      if (!closed) {
        if (deadline) parts.lifetime.deadline = deadline;
        // The parent keeps the scope until it is released, so that it waits for it.
        closed = run(release(children, parts.lifetime)).finally(() =>
          parts.parent?.children.delete(open),
        );
      }
      return closed;
    },
  };
  parts.parent?.children.add(open);
  return open;
}
