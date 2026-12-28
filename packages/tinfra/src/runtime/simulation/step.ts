import { InvalidStepError, RunEndedError } from './errors';
import type { Actor, ActorContext, Decision, Ending, OperationId } from './model';
import { isFinished, transition } from './state';
import type { ActorState } from './state';

interface Settlement {
  readonly outcome: 'completed' | 'failed';
  deliver(): void;
}
interface PendingStep {
  readonly id: OperationId;
  perform(): Promise<Settlement>;
  reject(error: Error): void;
}
export interface ActorRecord {
  readonly name: string;
  state: ActorState;
  pending: PendingStep | undefined;
  /** It has had a rejection that ends its part in the run, so later requests never settle. */
  told: boolean;
  /** It requested again after being told. */
  retried: boolean;
  readonly occurrences: Map<string, number>;
}
export type Entry = Omit<Decision, 'outcome'> & { outcome: Decision['outcome'] };

/** The state of one run, which its driver and its actors share. */
export class Execution {
  readonly controller = new AbortController();
  readonly journal: Entry[] = [];
  readonly actors: ActorRecord[] = [];
  ending: Ending | undefined;
  private watcher: (() => void) | undefined;

  constructor(readonly stallMs: number) {}

  get signal() {
    return this.controller.signal;
  }
  ended() {
    return this.ending !== undefined;
  }
  /** The first ending wins, and is returned. */
  end(ending: Ending) {
    this.ending ??= ending;
    this.changed();
    return this.ending;
  }
  changed() {
    this.watcher?.();
  }
  /** Resolves once the condition holds, checking it now and on every change. */
  when(condition: () => boolean) {
    return new Promise<void>((resolve) => {
      this.watcher = () => {
        if (condition()) resolve();
      };
      this.watcher();
    });
  }
}

/**
 * Why a request registers no operation: an error to reject it with, or `'ignored'` when it must
 * never settle. `undefined` accepts it.
 */
function refuse(
  execution: Execution,
  actor: ActorRecord,
  operation: string,
): Error | 'ignored' | undefined {
  if (actor.told) {
    actor.retried = true;
    execution.changed();
    return 'ignored';
  }
  const finished = isFinished(actor.state);
  if (execution.ended() && !finished) {
    actor.told = true;
    return new RunEndedError();
  }
  if (!finished && !actor.pending) return undefined;
  execution.end({ status: 'invalid_step', actor: actor.name, operation });
  if (finished) return 'ignored';
  actor.told = true;
  return new InvalidStepError(actor.name, operation);
}

function createContext(execution: Execution, actor: ActorRecord): ActorContext {
  const step = <T>(operation: string, execute: (signal: AbortSignal) => T | PromiseLike<T>) => {
    const promise = new Promise<T>((resolve, reject) => {
      const refusal = refuse(execution, actor, operation);
      if (refusal === 'ignored') return;
      if (refusal) {
        reject(refusal);
        return;
      }
      const occurrence = (actor.occurrences.get(operation) ?? 0) + 1;
      actor.occurrences.set(operation, occurrence);
      actor.pending = {
        id: { actor: actor.name, operation, occurrence },
        reject,
        perform: () =>
          new Promise<T>((done) => {
            done(execute(execution.signal));
          }).then(
            (value): Settlement => ({ outcome: 'completed', deliver: () => resolve(value) }),
            (error: unknown): Settlement => ({ outcome: 'failed', deliver: () => reject(error) }),
          ),
      };
      actor.state = transition(actor.state, 'waiting');
      execution.changed();
    });
    promise.catch(() => {});
    return promise;
  };
  return { signal: execution.signal, step, checkpoint: (name) => step(name, () => {}) };
}

/** Records that the function of an actor returned or threw. */
function finish(
  execution: Execution,
  actor: ActorRecord,
  failure?: { readonly error: unknown },
): void {
  let state: ActorState = failure ? 'failed' : 'completed';
  if (execution.ended() || actor.pending) state = 'cancelled';
  if (failure) execution.end({ status: 'actor_failed', actor: actor.name, error: failure.error });
  else if (actor.pending) {
    const { operation } = actor.pending.id;
    execution.end({ status: 'invalid_step', actor: actor.name, operation });
  }
  actor.state = transition(actor.state, state);
  execution.changed();
}

export function startActor(execution: Execution, name: string, body: Actor): ActorRecord {
  const actor: ActorRecord = {
    name,
    state: transition('created', 'running'),
    pending: undefined,
    told: false,
    retried: false,
    occurrences: new Map(),
  };
  const context = createContext(execution, actor);
  void new Promise((done) => {
    done(body(context));
  }).then(
    () => finish(execution, actor),
    (error: unknown) => finish(execution, actor, { error }),
  );
  return actor;
}

/** Rejects the operation the actor is waiting on or running, so that it can clean up. */
export function tell(actor: ActorRecord): void {
  if (!actor.pending) return;
  actor.told = true;
  actor.pending.reject(new RunEndedError());
}

/** Runs the selected operation. After the run ended its result no longer reaches the journal. */
export function perform(execution: Execution, actor: ActorRecord, entry: Entry): void {
  const step = actor.pending;
  if (!step) return;
  actor.state = transition(actor.state, 'executing');
  void step.perform().then((settlement) => {
    if (execution.ended()) tell(actor);
    else {
      entry.outcome = settlement.outcome;
      actor.pending = undefined;
      actor.state = transition(actor.state, 'running');
      settlement.deliver();
    }
    execution.changed();
  });
}
