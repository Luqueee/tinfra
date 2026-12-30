import type { CheckContext } from './context';

export interface FaultArming extends CheckContext {
  /** Takes one injection from the budget; on `false` the fault applies nothing. */
  readonly admit: () => boolean;
}

/** One application of a fault. */
export type Injection<Seen = unknown> = {
  /** What was done and where, made of names and route templates only. */
  readonly label: string;
  /** What the fault observed, for the author's `verify`. */
  readonly seen: Seen;
} & (
  | {
      /** It cut the submission's own connection, which also proves which one it reached. */
      readonly effect: 'cut';
      readonly submission: number;
    }
  | {
      /**
       * `failed`: it failed a call. `held`: its delay still held one when the submission ended.
       * `applied`: neither, so it excuses nothing.
       */
      readonly effect: 'failed' | 'held' | 'applied';
      readonly submission: number | 'unproven';
    }
);

export interface FaultReport<Seen = unknown> {
  readonly injections: readonly Injection<Seen>[];
  /** Why it cannot claim what it covers, such as a reused route without `when`: `incomplete`. */
  readonly uncovered?: string;
  /** The single faults a catalog derived from the calls it saw. */
  readonly found?: readonly Fault<Seen>[];
}

export interface ArmedFault<Seen = unknown> {
  /** Runs one submission, numbered from 0, so that injections can be attributed to it. */
  submit<T>(submission: number, run: () => Promise<T>): Promise<T>;
  report(): FaultReport<Seen>;
  /** Stops matching, settles what is pending and restores the route; rejects if it cannot. */
  release(): Promise<void>;
}

/** What a check needs from a fault, whatever disrupts and however. */
export interface Fault<Seen = unknown> {
  arm(arming: FaultArming): Promise<ArmedFault<Seen>>;
}
