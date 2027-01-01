import { Deferred, Effect } from 'effect';
import type { ArmedFault, Fault, FaultArming, FaultReport } from '../../checks';
import { injectionsOf, lostOrigin, madeBy } from './injections';
import type { Entry, Loss } from './injections';
import type { FaultRequest, HttpFaultSeen } from './model';
import { described, generalize, labelOf, pathOf, selects } from './rule';
import type { Incoming, Rule, View } from './rule';

/** A call that discovery saw, identified as the faulted scenario will see it. */
export interface Discovered {
  readonly service: string;
  readonly method: string;
  readonly path: string;
  readonly turn: number;
}

export interface Setting {
  /** The network was activated before, so an earlier scenario may still be calling. */
  readonly reused: boolean;
  readonly endpoints: Readonly<Record<string, string>>;
  /** The single faults of what was discovered. */
  readonly found: (calls: readonly Discovered[]) => readonly Fault<HttpFaultSeen>[];
  readonly done: () => void;
}

/** One call that the fault selected and that is being carried. */
export interface Applied {
  /** The delay has passed, or the lost reply is complete. */
  readonly settle: () => void;
  /** The caller left. */
  readonly left: () => void;
}

export interface Selected {
  readonly rule: Rule;
  /** Runs `when`, once. */
  readonly passes: (view: View) => boolean;
  /** Takes one injection, unless the fault may not act on this call. */
  readonly take: (upstreamStatus?: number) => Applied | undefined;
}

/** How long release waits for the service to finish a reply that was already cut. */
const CONFIRM_MS = 5000;

/** One armed fault on one network, from `arm` to `release`. */
export class Activation implements ArmedFault<HttpFaultSeen> {
  /** No more calls are broken: what is held goes on. */
  readonly released = Deferred.makeUnsafe<void>();
  /** A lost reply that did not finish is abandoned. */
  readonly cutoff = Deferred.makeUnsafe<void>();
  readonly #drained = Deferred.makeUnsafe<void>();
  readonly #open = new Set<number>();
  readonly #problems = new Set<string>();
  readonly #entries: Entry[] = [];
  readonly #turns = new Map<string, number>();
  readonly #calls: Discovered[] = [];
  readonly #losses: Loss[] = [];
  /** Services of which the proxy cut a reply for a reason that is not the fault. */
  readonly dropped = new Set<string>();
  readonly #blind: boolean;
  #admitting = true;
  #matches = 0;
  #pending = 0;
  #releasing: Promise<void> | undefined;

  constructor(
    readonly rule: Rule,
    private readonly arming: FaultArming,
    private readonly setting: Setting,
  ) {
    this.#blind = !rule.when && setting.reused;
    if (this.#blind) {
      this.#problems.add(
        'nothing was broken: without `when`, no call can be told apart on a network that was used before. Give `when`, or a network of its own',
      );
    }
  }

  async submit<T>(submission: number, run: () => Promise<T>): Promise<T> {
    this.#open.add(submission);
    try {
      return await run();
    } catch (error) {
      const origin = lostOrigin(error);
      if (origin !== undefined) this.#losses.push({ submission, origin });
      throw error;
    } finally {
      this.#open.delete(submission);
      for (const entry of this.#entries) {
        const mine = entry.submission === submission || entry.submission === 'unproven';
        if (mine && entry.holding) entry.held = true;
      }
    }
  }

  /** `undefined` when the call only passes: it is then streamed and never read. */
  select(call: Incoming): Selected | undefined {
    const admitting = this.#admitting && this.#open.size > 0 && !this.#blind;
    if (!admitting || !selects(this.rule, call, this.arming.id)) return undefined;
    // Who made the call is known now: a later submission may be the open one when it is broken.
    const reached = [...this.#open];
    return {
      rule: this.rule,
      passes: (view) => this.#passes(call, view),
      take: (status) => this.#take(call, reached, status),
    };
  }

  refused(protocol: string): void {
    this.#problems.add(`the network does not carry a protocol that was used: ${protocol}`);
  }

  interrupt(): void {
    this.#admitting = false;
    this.#problems.add('the network closed while the fault was armed');
    Deferred.doneUnsafe(this.released, Effect.void);
    Deferred.doneUnsafe(this.cutoff, Effect.void);
    Deferred.doneUnsafe(this.#drained, Effect.void);
  }

  report(): FaultReport<HttpFaultSeen> {
    const { injections, untold } = injectionsOf({
      entries: this.#entries,
      losses: this.#losses,
      dropped: this.dropped,
      endpoints: this.setting.endpoints,
      rule: this.rule,
      matches: this.#matches,
    });
    const uncovered = [this.#uncovered(), untold].filter(Boolean).join('; ');
    const catalog = this.rule.kind === 'observe';
    return {
      injections,
      ...(uncovered && { uncovered }),
      ...(catalog && { found: this.setting.found(this.#calls) }),
    };
  }

  release(): Promise<void> {
    return (this.#releasing ??= Effect.runPromise(this.#release()));
  }

  #release() {
    return Effect.suspend(() => {
      this.#admitting = false;
      Deferred.doneUnsafe(this.released, Effect.void);
      if (this.#pending === 0) Deferred.doneUnsafe(this.#drained, Effect.void);
      return Effect.timeoutOption(Deferred.await(this.#drained), CONFIRM_MS);
    }).pipe(
      Effect.andThen(
        Effect.suspend(() => {
          if (this.#pending > 0) {
            this.#problems.add(
              'unconfirmed: a reply was cut, but the service did not finish it in time',
            );
          }
          this.setting.done();
          return Deferred.succeed(this.cutoff, undefined);
        }),
      ),
      Effect.asVoid,
    );
  }

  #uncovered(): string {
    if (this.#problems.size > 0 || this.#matches > 0) return [...this.#problems].join('; ');
    const { service } = this.rule;
    const endpoints = Object.entries(this.setting.endpoints)
      .filter(([name]) => service === undefined || name === service)
      .map(([name, url]) => `${name} (${url})`);
    const asked = described(this.rule);
    return `no call matched${asked && ` ${asked}`}. Is the application using ${endpoints.join(', ')}?`;
  }

  #passes(call: Incoming, view: View): boolean {
    if (this.rule.when && !this.#asked(view)) return false;
    this.#matches += 1;
    const { turn, kind } = this.rule;
    if (kind !== 'observe' && turn === undefined) return true;
    const path = generalize(pathOf(call.url), this.arming.id);
    const key = `${call.service} ${call.method} ${path}`;
    const seen = this.#turns.get(key) ?? 0;
    this.#turns.set(key, seen + 1);
    if (kind !== 'observe') return seen === turn;
    this.#calls.push({ service: call.service, method: call.method, path, turn: seen });
    return false;
  }

  /** A `when` that throws, or reads a body it cannot have, selects nothing and covers nothing. */
  #asked(view: View): boolean {
    let unreadable = false;
    const request = view();
    const guarded: FaultRequest = {
      method: request.method,
      path: request.path,
      query: request.query,
      headers: request.headers,
      get body() {
        try {
          return request.body;
        } catch (error) {
          unreadable = true;
          throw error;
        }
      },
    };
    const { id, signal } = this.arming;
    let answer: unknown;
    try {
      answer = this.rule.when?.(guarded, { id, signal });
    } catch {
      this.#problems.add('`when` threw, so nothing was broken on that call');
      return false;
    }
    if (!unreadable) return answer === true;
    this.#problems.add('`when` read a body that is compressed or larger than 1 MiB');
    return false;
  }

  /** Whether one more injection is wanted, before the budget is asked. */
  #wants(upstreamStatus: number | undefined): boolean {
    const { kind, once, status } = this.rule;
    if (!this.#admitting || (once && this.#entries.length > 0)) return false;
    return kind !== 'loseReply' || status === undefined || status === upstreamStatus;
  }

  #take(
    call: Incoming,
    reached: readonly number[],
    upstreamStatus: number | undefined,
  ): Applied | undefined {
    const { kind } = this.rule;
    if (kind === 'observe' || !this.#wants(upstreamStatus) || !this.arming.admit())
      return undefined;
    const entry: Entry = {
      label: labelOf(kind, this.rule, call, this.arming.id),
      ...madeBy(reached, this.#open),
      seen: {
        fault: kind,
        service: call.service,
        method: call.method,
        path: pathOf(call.url),
        ...(upstreamStatus !== undefined && { upstreamStatus }),
      },
      holding: kind === 'latency',
      held: false,
    };
    this.#entries.push(entry);
    return this.#applied(entry);
  }

  #applied(entry: Entry): Applied {
    const lost = entry.seen.fault === 'loseReply';
    if (lost) this.#pending += 1;
    return {
      settle: () => {
        entry.holding = false;
        if (!lost) return;
        this.#pending -= 1;
        if (this.#pending === 0 && !this.#admitting) {
          Deferred.doneUnsafe(this.#drained, Effect.void);
        }
      },
      left: () => {
        if (entry.holding) entry.held = true;
      },
    };
  }
}
