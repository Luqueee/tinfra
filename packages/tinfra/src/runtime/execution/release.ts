import { Effect, Semaphore } from 'effect';
import type { Deadline } from '../resources';

/** How to undo one resource: the steps in the order they run, the last one taken first. */
export type Releases = Array<(signal: AbortSignal) => unknown>;

interface ReleaseOptions {
  readonly concurrency: number;
  readonly deadline: Deadline;
  readonly failed: (id: string, cause: unknown) => void;
}

/**
 * Runs each release only after those of everything that depends on it, independent ones at the same
 * time, at most `concurrency` of them. `releases` is in acquisition order, so a dependency always
 * comes before whatever depends on it.
 */
export function inDependencyOrder(
  releases: ReadonlyMap<string, Effect.Effect<void>>,
  dependencies: ReadonlyMap<string, readonly string[]>,
  concurrency: number,
) {
  return Effect.gen(function* () {
    const slots = yield* Semaphore.make(concurrency);
    /** The releases that have to end before the one of each resource starts. */
    const dependents = new Map<string, Effect.Effect<void>[]>();
    const ordered: Effect.Effect<void>[] = [];
    // Newest first, so every dependent of a resource is known when its turn comes.
    const acquired = Array.from(releases);
    for (let entry = acquired.pop(); entry; entry = acquired.pop()) {
      const [id, release] = entry;
      const after = Effect.all(dependents.get(id) ?? [], {
        concurrency: 'unbounded',
        discard: true,
      }).pipe(Effect.andThen(slots.withPermit(release)));
      const cached = yield* Effect.cached(after);
      ordered.push(cached);
      for (const dependency of dependencies.get(id) ?? []) {
        const waiting = dependents.get(dependency);
        if (waiting) waiting.push(cached);
        else dependents.set(dependency, [cached]);
      }
    }
    yield* Effect.all(ordered, { concurrency: 'unbounded', discard: true });
  });
}

type StepOptions = Pick<ReleaseOptions, 'deadline' | 'failed'>;

/** Undoes one resource against `deadline`; a step that fails does not stop the next one. */
export function releaseSteps(id: string, steps: Releases, { deadline, failed }: StepOptions) {
  return Effect.forEach(
    steps,
    (step) =>
      deadline
        .run(`Resource ${id}`, () => step(deadline.signal))
        .pipe(Effect.catch((cause) => Effect.sync(() => failed(id, cause)))),
    { discard: true },
  );
}

/**
 * Releases what was acquired, against one deadline, in the order of `inDependencyOrder`. `held` is
 * in acquisition order.
 */
export function releaseAll(
  held: ReadonlyMap<string, Releases>,
  dependencies: ReadonlyMap<string, readonly string[]>,
  { concurrency, ...options }: ReleaseOptions,
) {
  const releases = new Map(
    Array.from(held, ([id, steps]) => [id, releaseSteps(id, steps, options)]),
  );
  return inDependencyOrder(releases, dependencies, concurrency);
}
