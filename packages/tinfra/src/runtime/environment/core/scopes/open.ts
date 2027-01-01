import { Effect, Exit, Result } from 'effect';
import { combineFailures, TinfraError } from '../../../errors';
import { attempt, closeLifetime, disposeOf, own, run, SessionError } from '../lifetime';
import type { Lifetime } from '../lifetime';
import type { State, ValueEntry } from '../state';
import type { CloseOptions, Deadline, ScopeKind } from '../../types';
import { guard } from '../hosting';
import type { ScopedPlan } from '../hosting';
import type { SessionOutputs } from '../../types';

export type Values = Map<string, unknown>;

/** The owner of what a session shares, which its children ask for more through. */
export interface Owner {
  readonly all: ReadonlyMap<string, unknown>;
  readonly outputs: SessionOutputs;
  /** Opens what of `names` lives as long as the session, if it is not open yet. */
  get(names: readonly string[]): Promise<unknown>;
  /** The death that ended the session, if one did. */
  death(): Error | undefined;
  /** Runs `work` while what is up stays up. */
  guard<A>(work: () => Promise<A>): Promise<A>;
}

/** What a scope holds of each child, from before it is open until it is released. */
export interface Child {
  readonly closing: boolean;
  /** `deadline` is that of a cleanup already under way, which this child is part of. */
  close(options?: CloseOptions, deadline?: Deadline): Promise<void>;
}

/** The untyped half of a scope; `tinfra.ts` gives it its public type. */
export interface Open extends Child {
  readonly kind: ScopeKind;
  readonly state: State;
  readonly all: Values;
  readonly plan: ScopedPlan;
  readonly outputs: SessionOutputs;
  readonly names: readonly string[];
  readonly owner: Owner;
  readonly children: Set<Child>;
  /** Whether it or an enclosing scope is closing: nothing more opens inside it. */
  readonly ending: boolean;
  fail(options: CloseOptions): void;
  /** Opens what of `names` this scope does not have yet, each where it lives. */
  extend(names: readonly string[]): Promise<unknown>;
  /** Runs `work` while what this scope and the enclosing ones use stays up. */
  guard<A>(work: () => Promise<A>): Promise<A>;
}

export interface Parts {
  readonly kind: ScopeKind;
  readonly state: State;
  readonly all: Values;
  readonly plan: ScopedPlan;
  readonly outputs: SessionOutputs;
  readonly names: readonly string[];
  readonly lifetime: Lifetime;
  readonly owner: Owner;
  readonly parent?: Open;
  /** How a scope of its own grows; without it, what the session shares is all it can ask for. */
  readonly extend?: Open['extend'];
}

/** Closes after `error`; what fails to close follows it and never replaces it. */
export async function closeFailed(error: unknown, close: () => Promise<unknown>): Promise<never> {
  await close().catch((cleanupError: unknown) => {
    throw combineFailures([error, cleanupError]);
  });
  throw error;
}

/** Releases the lifetime and fails with what could not be released. */
export function released(lifetime: Lifetime) {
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
function release(children: ReadonlySet<Child>, lifetime: Lifetime) {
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

/** What is up for a scope: what the session shares, and what it and the enclosing scopes started. */
function guarding({ owner, parent, lifetime }: Parts): Open['guard'] {
  const outer: Open['guard'] = (work) => (parent ?? owner).guard(work);
  const { lost } = lifetime;
  if (!lost) return outer;
  const death = () => {
    const reason: unknown = lost.signal.reason;
    return reason instanceof TinfraError ? reason : undefined;
  };
  const started = { signal: lost.signal, death };
  return (work) => outer(() => guard(started, work));
}

export function assemble(parts: Parts): Open {
  const children = new Set<Child>();
  let closed: Promise<void> | undefined;
  const open: Open = {
    kind: parts.kind,
    state: parts.state,
    all: parts.all,
    plan: parts.plan,
    outputs: parts.outputs,
    names: parts.names,
    owner: parts.owner,
    children,
    extend: parts.extend ?? ((names) => parts.owner.get(names)),
    guard: guarding(parts),
    get closing() {
      return closed !== undefined;
    },
    get ending() {
      return closed !== undefined || parts.parent?.ending === true;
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

export function build(name: string, entry: ValueEntry, all: Values, lifetime: Lifetime) {
  return Effect.gen(function* () {
    const needs: Record<string, unknown> = {};
    for (const need of entry.needs) {
      if (!all.has(need))
        return yield* Effect.fail(
          new SessionError({
            cause: new TinfraError(
              'scope_violation',
              `Binding "${name}" needs "${need}", which is not open in this scope or an enclosing one`,
            ),
          }),
        );
      needs[need] = all.get(need);
    }
    const value = yield* own(
      lifetime,
      attempt(async () => entry.build(Object.freeze(needs))),
      (owned) => (entry.dispose ?? disposeOf)(owned),
      { what: `Value "${name}"` },
    );
    all.set(name, value);
    return undefined;
  });
}
