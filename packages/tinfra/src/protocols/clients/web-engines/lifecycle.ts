import { Cause, Effect, Exit, Scope } from 'effect';
import { attempt } from '../web/driver';
import type { RawWebEvent } from '../web/observation';

/** Runs an internal Effect at the Promise boundary, preserving cancellation and failures. */
export async function execute<A>(
  effect: Effect.Effect<A, unknown>,
  signal?: AbortSignal,
): Promise<A> {
  signal?.throwIfAborted();
  const result = await Effect.runPromiseExit(effect, signal ? { signal } : undefined);
  if (Exit.isFailure(result)) {
    if (signal?.aborted) throw signal.reason;
    throw Cause.squash(result.cause);
  }
  return result.value;
}

/** Owns a resource in a scope until explicit close or failed acquisition. */
export function own<A>(
  acquire: Effect.Effect<A, unknown>,
  release: (value: A) => Effect.Effect<void, unknown>,
) {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const open = Scope.provide(
      Effect.acquireRelease(acquire, (value) => Effect.orDie(release(value))),
      scope,
    );
    return yield* Effect.gen(function* () {
      const value = yield* open;
      let closing: Promise<void> | undefined;
      return { value, close: () => (closing ??= execute(Scope.close(scope, Exit.void))) };
    }).pipe(
      Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(scope, Exit.void) : Effect.void)),
    );
  });
}

export const closing = (close: () => Promise<void>) => attempt(close);

function isCollector(value: unknown): value is { gc(synchronously: boolean): void } {
  return (
    typeof value === 'object' && value !== null && 'gc' in value && typeof value.gc === 'function'
  );
}

/**
 * Playwright talks to its browser over two extra pipes of the child process. Bun before 1.5.0 can
 * close the pipes of a new child when it later collects an earlier one, and then the launch, a new
 * page or `close()` never settles. Collecting right before the spawn leaves no earlier pipe to do
 * it. Does nothing outside Bun.
 */
export function releaseStalePipes(): void {
  const runtime: unknown = Reflect.get(globalThis, 'Bun');
  if (isCollector(runtime)) runtime.gc(true);
}

/** The raw events of a browser context, consumed in order by the observation log. */
export class Events implements AsyncIterable<RawWebEvent> {
  private readonly queue: RawWebEvent[] = [];
  private readonly waiting: {
    resolve: (value: IteratorResult<RawWebEvent>) => void;
    reject: (error: unknown) => void;
  }[] = [];
  private failure: { error: unknown } | undefined;
  private ended = false;

  push(event: RawWebEvent): void {
    if (this.ended) return;
    const next = this.waiting.shift();
    if (next) next.resolve({ value: event, done: false });
    else this.queue.push(event);
  }

  end(): void {
    this.ended = true;
    for (const next of this.waiting.splice(0)) next.resolve({ value: undefined, done: true });
  }

  fail(error: unknown): void {
    if (this.ended) return;
    this.ended = true;
    this.failure = { error };
    for (const next of this.waiting.splice(0)) next.reject(error);
  }

  [Symbol.asyncIterator](): AsyncIterator<RawWebEvent> {
    return {
      next: () => {
        const event = this.queue.shift();
        if (event) return Promise.resolve({ value: event, done: false });
        if (this.failure) return Promise.reject(this.failure.error);
        if (this.ended) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }));
      },
    };
  }
}
