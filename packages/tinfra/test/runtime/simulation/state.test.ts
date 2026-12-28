import { describe, expect, it } from 'vitest';
import { isFinished, transition } from '../../../src/runtime/simulation/state';
import type { ActorState } from '../../../src/runtime/simulation/state';

const states: readonly ActorState[] = [
  'created',
  'running',
  'waiting',
  'executing',
  'completed',
  'failed',
  'cancelled',
];
/** The edges of the diagram in the plan. */
const edges = new Set([
  'created>running',
  'running>waiting',
  'waiting>executing',
  'executing>running',
  'running>completed',
  'running>failed',
  'waiting>cancelled',
  'executing>cancelled',
  'running>cancelled',
]);
const pairs = states.flatMap((from) => states.map((to) => [from, to] as const));

describe('actor transitions', () => {
  it.each(pairs)('allows %s to %s only when the diagram does', (from, to) => {
    if (edges.has(`${from}>${to}`)) expect(transition(from, to)).toBe(to);
    else expect(() => transition(from, to)).toThrow(`from ${from} to ${to}`);
  });

  it('finishes an actor for good', () => {
    expect(states.filter(isFinished)).toEqual(['completed', 'failed', 'cancelled']);
  });
});
