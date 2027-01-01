import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { Deferred, Effect } from 'effect';
import type { Activation } from './faults/activation';
import { generalize } from './faults/rule';
import type { SurvivalTry } from './model';

export interface Message {
  readonly method: string;
  /** With its query. */
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
}

export interface Reply {
  readonly status: number;
  readonly headers: OutgoingHttpHeaders;
  readonly body: Uint8Array;
  readonly trailers?: IncomingHttpHeaders;
}

export const FAULTS = ['unreachable', 'reply lost', 'error 503'] as const;
export type Call = NonNullable<SurvivalTry['call']>;
export type Plan = Call & { readonly fault: (typeof FAULTS)[number] };

export interface How {
  /** The call to break. */
  readonly plan?: Plan;
  /** Two clients run at once: make their calls meet. */
  readonly twice?: boolean;
}

interface Attempt extends How {
  readonly id: string;
  /** Preparing: its calls are neither broken nor listed. */
  readonly given?: boolean;
  readonly calls: Call[];
  readonly waiting: Map<string, Deferred.Deferred<void>>;
  /** Whether the plan was carried out. */
  broke: boolean;
}

/** How long a call waits for its twin. */
const MEET_MS = 300;

const UNAVAILABLE: Reply = {
  status: 503,
  headers: { 'content-type': 'application/json', 'content-length': 2 },
  body: Buffer.from('{}'),
};

/** Losing the reply of a read is the same as not reaching the service. */
export const isRead = ({ operation }: Call) => /^(?:GET|HEAD|OPTIONS) /.test(operation);

/** The same for equal calls, whatever their turn. */
export const operationKey = ({ service, operation }: Call) => `${service} ${operation}`;

/** Whether the caller made the broken call again. */
export const repeated = ({ calls, plan }: Attempt) =>
  plan !== undefined &&
  calls.some((call) => operationKey(call) === operationKey(plan) && call.turn > plan.turn);

function record(attempt: Attempt, service: string, { method, path }: Message): Call {
  const call = { service, operation: `${method} ${generalize(path, attempt.id)}`, turn: 0 };
  call.turn = attempt.calls.filter((other) => operationKey(other) === operationKey(call)).length;
  attempt.calls.push(call);
  return call;
}

/** Holds a call until the same one of the other client arrives, for a short time. */
const meet = (waiting: Attempt['waiting'], key: string) =>
  Effect.gen(function* () {
    const twin = waiting.get(key);
    if (twin) {
      waiting.delete(key);
      yield* Deferred.succeed(twin, undefined);
      return;
    }
    const mine = yield* Deferred.make<void>();
    waiting.set(key, mine);
    yield* Effect.timeoutOption(Deferred.await(mine), MEET_MS);
    if (waiting.get(key) === mine) waiting.delete(key);
  });

const answer = <E>(attempt: Attempt, call: Call, forward: Effect.Effect<Reply, E>) =>
  Effect.gen(function* () {
    if (attempt.twice) yield* meet(attempt.waiting, operationKey(call));
    const { plan } = attempt;
    if (!plan || operationKey(plan) !== operationKey(call) || plan.turn !== call.turn) {
      return yield* forward;
    }
    // A reply is only lost once the service has given it: until then nothing is proven.
    if (plan.fault === 'reply lost') yield* forward;
    attempt.broke = true;
    return plan.fault === 'error 503' ? UNAVAILABLE : undefined;
  });

/** Sees every call between services, and makes one of them fail when there is a plan. */
export class Wire {
  inFlight = 0;
  lastActivity = 0;
  #attempt: Attempt | undefined;
  readonly #past = new Set<string>();
  /** Calls the proxy would not carry, as `service protocol`. */
  readonly refused = new Set<string>();
  /** The fault that is armed. */
  fault: Activation | undefined;
  /** How many scenarios and faults have owned the network. */
  activations = 0;
  #owned = false;

  /** One owner at a time. Answers what frees the network, or nothing when it is taken. */
  claim(): (() => void) | undefined {
    if (this.#owned) return undefined;
    this.#owned = true;
    this.activations += 1;
    return () => {
      this.#owned = false;
    };
  }

  refuse(call: string): void {
    this.refused.add(call);
    this.fault?.refused(call);
  }

  /** While a scenario runs, faults may need whole calls. */
  get armed(): boolean {
    return this.#attempt !== undefined;
  }

  begin(attempt: How & { readonly id: string; readonly given?: boolean }): Attempt {
    if (this.#attempt && this.#attempt.id !== attempt.id) this.#past.add(this.#attempt.id);
    this.#attempt = { ...attempt, calls: [], waiting: new Map(), broke: false };
    return this.#attempt;
  }

  /** From now on calls only pass through; the ones being held go on. */
  readonly end = Effect.suspend(() => {
    const attempt = this.#attempt;
    this.#attempt = undefined;
    if (!attempt) return Effect.void;
    this.#past.add(attempt.id);
    const held = [...attempt.waiting.values()];
    return Effect.forEach(held, (one) => Deferred.succeed(one, undefined), { discard: true });
  });

  /** Answers `undefined` when the caller must not get any reply. */
  pass<E>(service: string, message: Message, forward: Effect.Effect<Reply, E>) {
    return Effect.suspend((): Effect.Effect<Reply | undefined, E> => {
      const attempt = this.#attempt;
      // A late call of an earlier attempt must not be broken or counted in this one.
      if (!attempt || this.#isLate(message)) return forward;
      this.#touch(1);
      return Effect.ensuring(
        attempt.given ? forward : answer(attempt, record(attempt, service, message), forward),
        Effect.sync(() => this.#touch(-1)),
      );
    });
  }

  #touch(calls: number): void {
    this.inFlight += calls;
    this.lastActivity = performance.now();
  }

  #isLate({ path, headers, body }: Message): boolean {
    if (this.#past.size === 0) return false;
    const content = `${path}\n${JSON.stringify(headers)}\n${body.toString('latin1')}`;
    return [...this.#past].some((id) => content.includes(id));
  }
}
