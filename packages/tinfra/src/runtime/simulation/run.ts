import { Effect } from 'effect';
import { choose, compareNames } from './decide';
import type { Actor, Ending, Expected, RunLimits, RunResult, Scenario } from './model';
import { isFinished } from './state';
import { Execution, perform, startActor, tell } from './step';
import type { ActorRecord, Entry } from './step';

// Captured when the module loads, so tests that fake the global timers cannot freeze a run.
const { setTimeout: later, clearTimeout: cancel, setImmediate: soon } = globalThis;
const { clearImmediate: unsoon } = globalThis;

type Outcome<T> = { readonly value: T } | { readonly error: unknown };
type Stall = Pick<Extract<Ending, { status: 'stalled' }>, 'phase' | 'actor'>;

/** Lets one event-loop turn pass. */
const turn = Effect.callback<void>((resume) => {
  const handle = soon(() => resume(Effect.void));
  return Effect.sync(() => unsoon(handle));
});

interface Deadline {
  readonly expired: () => boolean;
  readonly handle: NodeJS.Timeout;
}

/** Arms a real timer for the rest of the scope. */
function deadline(execution: Execution) {
  return Effect.acquireRelease(
    Effect.sync((): Deadline => {
      let expired = false;
      const handle = later(() => {
        expired = true;
        execution.changed();
      }, execution.stallMs);
      return { expired: () => expired, handle };
    }),
    ({ handle }) => Effect.sync(() => cancel(handle)),
  );
}

/** Waits until `done` or the deadline, and says whether `done` was reached. */
function wait(execution: Execution, limit: Deadline, done: () => boolean) {
  return Effect.map(
    Effect.promise(() => execution.when(() => done() || limit.expired())),
    () => done(),
  );
}

/** Waits for one phase with its own deadline and ends the run as stalled when it passes. */
function phase(execution: Execution, stall: Stall, done: () => boolean) {
  return Effect.scoped(
    Effect.gen(function* () {
      const limit = yield* deadline(execution);
      const reached = yield* wait(execution, limit, () => execution.ended() || done());
      if (!reached) execution.end({ status: 'stalled', ...stall });
    }),
  );
}

/** Runs `setup` or `check` under the deadline; `undefined` when the run ended first. */
function attempt<T>(execution: Execution, name: 'setup' | 'check', work: () => T | PromiseLike<T>) {
  return Effect.gen(function* () {
    const box: { outcome?: Outcome<T> } = {};
    const keep = (outcome: Outcome<T>) => {
      box.outcome = outcome;
      execution.changed();
    };
    void new Promise<T>((done) => {
      done(work());
    }).then(
      (value) => keep({ value }),
      (error: unknown) => keep({ error }),
    );
    yield* phase(execution, { phase: name }, () => box.outcome !== undefined);
    return execution.ended() ? undefined : box.outcome;
  });
}

/** Waits for the actor to request an operation or finish, then lets late misuse surface. */
function settle(execution: Execution, actor: ActorRecord) {
  return Effect.gen(function* () {
    const stall = { phase: 'actor', actor: actor.name } as const;
    yield* phase(execution, stall, () => actor.state !== 'running');
    yield* turn;
  });
}

function startActors(execution: Execution, entries: readonly (readonly [string, Actor])[]) {
  return Effect.gen(function* () {
    for (const [name, body] of entries.toSorted(([a], [b]) => compareNames(a, b))) {
      if (execution.ended()) return;
      const actor = startActor(execution, name, body);
      execution.actors.push(actor);
      yield* settle(execution, actor);
    }
  });
}

/** Chooses among the waiting actors and records the decision before anything runs. */
function select(
  execution: Execution,
  waiting: readonly ActorRecord[],
  expected: Expected | undefined,
  maxSteps: number,
) {
  if (execution.journal.length >= maxSteps) {
    execution.end({ status: 'step_limit' });
    return undefined;
  }
  const enabled = waiting.flatMap((actor) => (actor.pending ? [actor.pending.id] : []));
  const index = choose(enabled, expected);
  const actor = waiting[index];
  const selected = enabled[index];
  if (actor && selected) {
    const entry: Entry = { enabled, selected, outcome: 'pending' };
    execution.journal.push(entry);
    return { actor, entry };
  }
  if (expected) execution.end({ status: 'diverged', expected, enabled });
  return undefined;
}

/** Takes decisions while every unfinished actor is waiting. */
function decide(execution: Execution, expected: readonly Expected[], maxSteps: number) {
  return Effect.gen(function* () {
    for (;;) {
      if (execution.ended()) return;
      const waiting = execution.actors.filter((actor) => actor.state === 'waiting');
      if (waiting.length === 0) break;
      const next = select(execution, waiting, expected[execution.journal.length], maxSteps);
      if (!next) return;
      const { actor, entry } = next;
      perform(execution, actor, entry);
      const stall = { phase: 'operation', actor: actor.name } as const;
      yield* phase(execution, stall, () => actor.state !== 'executing');
      if (!execution.ended()) yield* settle(execution, actor);
    }
    const left = expected[execution.journal.length];
    if (left) execution.end({ status: 'diverged', expected: left, enabled: [] });
  });
}

function drive<State>(
  execution: Execution,
  scenario: Scenario<State>,
  expected: readonly Expected[],
  maxSteps: number,
) {
  return Effect.gen(function* () {
    if (execution.ended()) return;
    const setup = yield* attempt(execution, 'setup', () =>
      new Promise<State>((done) => {
        done(scenario.setup());
      }).then((state) => ({
        state,
        actors: execution.ended() ? [] : Object.entries(scenario.actors(state)),
      })),
    );
    if (!setup) return;
    if ('error' in setup) {
      execution.end({ status: 'setup_failed', error: setup.error });
      return;
    }
    yield* startActors(execution, setup.value.actors);
    yield* decide(execution, expected, maxSteps);
    if (execution.ended()) return;
    const check = yield* attempt(execution, 'check', () => scenario.check(setup.value.state));
    if (check && 'error' in check) execution.end({ status: 'check_failed', error: check.error });
  });
}

/** Aborts the operations and tells each unfinished actor in order, under one shared deadline. */
function dismiss(execution: Execution) {
  return Effect.scoped(
    Effect.gen(function* () {
      execution.controller.abort();
      const limit = yield* deadline(execution);
      for (const actor of execution.actors) {
        if (isFinished(actor.state)) continue;
        if (actor.state === 'waiting') tell(actor);
        yield* wait(execution, limit, () => isFinished(actor.state) || actor.retried);
        // An operation that ignores the abort must not keep its actor from being told.
        tell(actor);
      }
      yield* turn;
    }),
  );
}

function listen(execution: Execution, signal: AbortSignal | undefined) {
  const abort = () => execution.end({ status: 'cancelled' });
  return Effect.acquireRelease(
    Effect.sync(() => {
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    }),
    () => Effect.sync(() => signal?.removeEventListener('abort', abort)),
  );
}

function execute<State>(
  scenario: Scenario<State>,
  expected: readonly Expected[],
  limits: RunLimits,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      // Node fires timers longer than a signed 32-bit number of milliseconds at once.
      const execution = new Execution(Math.min(limits.stallTimeoutMs, 2_147_483_647));
      yield* listen(execution, limits.signal);
      yield* drive(execution, scenario, expected, limits.maxSteps);
      const ending = execution.end({ status: 'completed' });
      yield* dismiss(execution);
      const unfinished = execution.actors.filter((actor) => !isFinished(actor.state));
      const result: RunResult = {
        ...ending,
        journal: execution.journal,
        unfinished: unfinished.map((actor) => actor.name),
      };
      return result;
    }),
  );
}

export function requirePositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1)
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
}

/**
 * Runs the actors of a scenario one declared operation at a time, following `expected` and then
 * actor order. Only operations declared with `step` are ordered: code between them, I/O started
 * outside them and other processes are not controlled, and synchronous code or an endless chain of
 * microtasks outside operations cannot be interrupted. `stalled` does not claim a deadlock.
 */
export async function run<State>(
  scenario: Scenario<State>,
  expected: readonly Expected[],
  limits: RunLimits,
): Promise<RunResult> {
  requirePositiveInteger('maxSteps', limits.maxSteps);
  requirePositiveInteger('stallTimeoutMs', limits.stallTimeoutMs);
  // Every decision suspends the fiber, so it never yields through Effect's global `setImmediate`.
  return Effect.runPromise(execute(scenario, expected, limits));
}
