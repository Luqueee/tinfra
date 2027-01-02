import type { Injection } from '../fault';
import type { Outcome } from '../outcome/model';

export interface Answer {
  readonly submission: number;
  readonly outcome: Outcome;
  readonly threw: boolean;
  /** Another submission of the same intent was sent after this one and replaces it. */
  readonly replayed: boolean;
}

export type Ruling =
  | { readonly kind: 'failed'; readonly answer: Answer; readonly why: string; fault?: string }
  /** The fault explains it, or may: `unproven` when nothing says which submission it reached. */
  | { readonly kind: 'excused'; readonly answer: Answer; readonly fault: string }
  | { readonly kind: 'unproven'; readonly answer: Answer; readonly fault: string }
  | { readonly kind: 'cancelled'; readonly answer: Answer };

const NO_RESULT = 'so `verify` has no result';

/** What an answer means before any fault is looked at. */
function reading({ outcome, threw, replayed }: Answer): 'fine' | 'excusable' | { why: string } {
  if (outcome.kind === 'unclassified') {
    return { why: 'it is neither an answer of the application nor a failure that is known' };
  }
  if (outcome.kind === 'transport') {
    if (!replayed) return { why: `there was no response, ${NO_RESULT}` };
    // A replay gets past a refused or late call. Who cut a connection must still be proven.
    return outcome.code === 'connection_lost' ? 'excusable' : 'fine';
  }
  if (threw) return { why: `it was thrown, ${NO_RESULT}: return it, for example with \`.result\`` };
  if (outcome.kind !== 'crashed') return 'fine';
  return outcome.failedDependency ? 'excusable' : { why: 'the application crashed' };
}

/** Whether a fault of this effect can be the reason for this answer. */
function explains({ effect }: Injection, { outcome }: Answer): boolean {
  if (outcome.kind === 'transport') return effect === 'cut';
  return effect === 'failed' || effect === 'held';
}

/** Says which fault a failure came after, because a fault does not excuse every answer. */
function failed(answer: Answer, why: string, injections: readonly Injection[]): Ruling {
  const fault = injections.find(
    ({ effect, submission }) =>
      effect !== 'applied' && (submission === answer.submission || submission === 'unproven'),
  )?.label;
  if (!fault) return { kind: 'failed', answer, why };
  const internal = answer.outcome.kind === 'crashed' && !answer.outcome.failedDependency;
  const hint = internal ? '; a failed dependency is reported with 502, 503 or 504' : '';
  return { kind: 'failed', answer, why: `${why}${hint}`, fault };
}

/**
 * Takes one injection for each answer that one of them explains, and returns the answers left.
 * No injection is used twice.
 */
function match(
  kind: 'excused' | 'unproven',
  pending: readonly Answer[],
  unused: Injection[],
  rulings: Ruling[],
): Answer[] {
  return pending.filter((answer) => {
    const reached = kind === 'excused' ? answer.submission : 'unproven';
    const at = unused.findIndex((one) => one.submission === reached && explains(one, answer));
    const [used] = at < 0 ? [] : unused.splice(at, 1);
    if (used) rulings.push({ kind, answer, fault: used.label });
    return !used;
  });
}

/** The ruling that needs no fault, if any, or `excusable` when only a fault can clear it. */
function first(answer: Answer, injections: readonly Injection[]): Ruling | 'excusable' | undefined {
  if (answer.outcome.kind === 'cancelled') return { kind: 'cancelled', answer };
  const read = reading(answer);
  if (read === 'fine') return undefined;
  return read === 'excusable' ? read : failed(answer, read.why, injections);
}

/**
 * Judges the answers of one scenario against what the fault did. One injection explains at most
 * one answer: those that reached a known submission are used first.
 */
export function judge(answers: readonly Answer[], injections: readonly Injection[]): Ruling[] {
  const rulings: Ruling[] = [];
  const pending: Answer[] = [];
  for (const answer of answers) {
    const ruled = first(answer, injections);
    if (ruled === 'excusable') pending.push(answer);
    else if (ruled) rulings.push(ruled);
  }
  const unused = [...injections];
  const left = match('unproven', match('excused', pending, unused, rulings), unused, rulings);
  const why = 'and no fault explains it';
  return [...rulings, ...left.map((answer) => ({ kind: 'failed' as const, answer, why }))];
}
