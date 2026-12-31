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
 * Releases what was acquired, against one deadline: a resource only after everything that depends
 * on it, independent ones at the same time, at most `concurrency` of them. `held` is in acquisition
 * order, so a dependency always comes before whatever depends on it.
 */
export function releaseAll(
  held: ReadonlyMap<string, Releases>,
  dependencies: ReadonlyMap<string, readonly string[]>,
  { concurrency, deadline, failed }: ReleaseOptions,
) {
  return Effect.gen(function* () {
    const slots = yield* Semaphore.make(concurrency);
    /** The releases that have to end before the one of each resource starts. */
    const dependents = new Map<string, Effect.Effect<void>[]>();
    const releases: Effect.Effect<void>[] = [];
    // Newest first, so every dependent of a resource is known when its turn comes.
    const acquired = Array.from(held);
    for (let entry = acquired.pop(); entry; entry = acquired.pop()) {
      const [id, steps] = entry;
      const release = Effect.forEach(
        steps,
        (step) =>
          deadline
            .run(`Resource ${id}`, () => step(deadline.signal))
            .pipe(Effect.catch((cause) => Effect.sync(() => failed(id, cause)))),
        { discard: true },
      );
      const after = Effect.all(dependents.get(id) ?? [], {
        concurrency: 'unbounded',
        discard: true,
      }).pipe(Effect.andThen(slots.withPermit(release)));
      const cached = yield* Effect.cached(after);
      releases.push(cached);
      for (const dependency of dependencies.get(id) ?? []) {
        const waiting = dependents.get(dependency);
        if (waiting) waiting.push(cached);
        else dependents.set(dependency, [cached]);
      }
    }
    yield* Effect.all(releases, { concurrency: 'unbounded', discard: true });
  });
}
