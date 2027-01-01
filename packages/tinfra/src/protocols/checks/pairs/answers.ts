import { brief } from '../errors';
import type { Injection } from '../fault';
import type { Call, Settled } from '../engine/calls';
import type { Scene } from '../engine/campaign';

export interface Attempted {
  readonly names: readonly string[];
  /** Indexed by the place of the operation in `run`. */
  readonly calls: readonly Call<unknown>[];
  /** Where it was sent, as in "in attempt 3" or "in `a` then `b`". */
  readonly where: string;
  readonly injections: readonly Injection[];
}

/** Why an answer fails the check by itself, whatever the orders left. */
function wrong({ outcome, settled }: Call<unknown>) {
  if (outcome.kind === 'crashed') {
    return { evidence: 'operation_crashed', why: 'the application crashed' };
  }
  if (outcome.kind === 'transport') {
    return { evidence: outcome.code, why: 'there was no response, so nobody knows what it wrote' };
  }
  if (outcome.kind === 'unclassified') {
    const why = 'it is neither an answer of the application nor a known failure';
    return { evidence: 'unclassified', why };
  }
  if (!settled.threw) return undefined;
  const why = 'it was thrown, so `read` has no result: return it, for example with `.result`';
  return { evidence: 'thrown', why };
}

const said = (settled: Settled<unknown>) => (settled.threw ? `: ${brief(settled.error)}` : '');

/** Records what is wrong with one answer, and returns whether nothing was. */
function one(scene: Scene, attempted: Attempted, call: Call<unknown>, at: number): boolean {
  const { names, where, injections } = attempted;
  const { outcome, settled } = call;
  const operation = names[at] ?? '';
  if (outcome.kind === 'cancelled') {
    scene.doubt(`${scene.name}: \`${operation}\` was cancelled`);
    return false;
  }
  const found = wrong(call);
  if (!found) return true;
  const fault = injections.find((hit) => hit.submission === at || hit.submission === 'unproven');
  const after = fault ? ` (after ${fault.label})` : '';
  const text = `\`${operation}\` ${outcome.label}${said(settled)}: ${found.why}${after}`;
  scene.fail({
    stage: 'run',
    text: `${text}, ${where}.`,
    group: text,
    detail: {
      evidence: found.evidence,
      operation,
      answer: outcome.label,
      ...(fault && { fault: fault.label }),
    },
    ...(settled.threw && { cause: settled.error }),
  });
  return false;
}

/**
 * Records what the answers prove alone. `clean` says that none is wrong by itself, and `results`
 * is there when `read` can be given the answer of every operation.
 */
export function judgeAnswers(scene: Scene, attempted: Attempted) {
  const { names, calls } = attempted;
  // `map` skips the operations that did not answer and keeps the places of the others.
  const clean = calls.map((call, at) => one(scene, attempted, call, at)).every(Boolean);
  const results = names.flatMap((name, at) => {
    const call = calls[at];
    if (!call || call.settled.threw) return [];
    const { kind, label } = call.outcome;
    if (kind === 'transport' || kind === 'cancelled' || kind === 'unclassified') return [];
    return [{ name, label, ok: kind === 'accepted', value: call.settled.value }];
  });
  return { clean, results: results.length === names.length ? results : undefined };
}

export type Results = NonNullable<ReturnType<typeof judgeAnswers>['results']>;
