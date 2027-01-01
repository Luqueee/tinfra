import type { Injection } from '../../checks';
import type { HttpFaultSeen } from './model';
import type { Rule } from './rule';

/** One call that the fault broke. */
export interface Entry {
  readonly label: string;
  readonly submission: number | 'unproven';
  readonly seen: Omit<HttpFaultSeen, 'matches'>;
  /** A delay that has not passed yet. */
  holding: boolean;
  /** It still held the call when the submission ended or the caller left. */
  held: boolean;
}

/** A submission that got no answer because a connection to `origin` was lost. */
export interface Loss {
  readonly submission: number;
  readonly origin: string;
}

/** The origin a client says its request went to, when it says its connection was lost. */
export function lostOrigin(error: unknown): string | undefined {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'connection_lost') {
    return undefined;
  }
  const origin: unknown = Reflect.get(error, '~origin');
  return typeof origin === 'string' ? origin : undefined;
}

/**
 * Which submission each cut to one service reached: the one that made the call, if it is known,
 * and then those left among the ones that lost a connection, unless there are more than cuts.
 */
function attribute(cuts: readonly Entry[], lost: number[], proven: Map<Entry, number>): boolean {
  const open: Entry[] = [];
  for (const entry of cuts) {
    if (entry.submission === 'unproven') {
      open.push(entry);
      continue;
    }
    const at = lost.indexOf(entry.submission);
    if (at < 0) continue;
    proven.set(entry, entry.submission);
    lost.splice(at, 1);
  }
  if (lost.length > open.length) return open.length === 0;
  open.forEach((entry, at) => {
    const submission = lost[at];
    if (submission !== undefined) proven.set(entry, submission);
  });
  return true;
}

/**
 * The cuts that a submission provably saw: it called the address of the network itself, so the
 * connection it lost is the one the fault cut. An application in between leaves no such proof.
 */
function attributed(
  entries: readonly Entry[],
  losses: readonly Loss[],
  endpoints: Readonly<Record<string, string>>,
) {
  const proven = new Map<Entry, number>();
  let untold = '';
  for (const [service, url] of Object.entries(endpoints)) {
    const { origin } = new URL(url);
    const lost = losses.flatMap((loss) => (loss.origin === origin ? [loss.submission] : []));
    const cuts = entries.filter(
      ({ seen }) =>
        seen.service === service && (seen.fault === 'loseReply' || seen.fault === 'unreachable'),
    );
    if (!attribute(cuts, lost, proven)) {
      untold = `it cannot be told which submission had its connection to ${service} cut`;
    }
  }
  return { proven, untold };
}

function effectOf({ seen, held }: Entry, { status = 0 }: Rule): 'failed' | 'held' | 'applied' {
  if (seen.fault === 'latency') return held ? 'held' : 'applied';
  return seen.fault !== 'respond' || status >= 400 ? 'failed' : 'applied';
}

interface Made {
  readonly entries: readonly Entry[];
  readonly losses: readonly Loss[];
  readonly endpoints: Readonly<Record<string, string>>;
  readonly rule: Rule;
  readonly matches: number;
}

/** What the fault did, as a check reads it; `untold` says why a cut has no submission. */
export function injectionsOf({ entries, losses, endpoints, rule, matches }: Made) {
  const { proven, untold } = attributed(entries, losses, endpoints);
  const injections = entries.map((entry): Injection<HttpFaultSeen> => {
    const done = { label: entry.label, seen: { ...entry.seen, matches } };
    const submission = proven.get(entry);
    return submission === undefined
      ? { ...done, submission: entry.submission, effect: effectOf(entry, rule) }
      : { ...done, submission, effect: 'cut' };
  });
  return { injections, untold };
}
