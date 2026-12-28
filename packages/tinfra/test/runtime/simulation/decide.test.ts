import { describe, expect, it } from 'vitest';
import type { Decision, OperationId } from '../../../src/runtime/simulation';
import { choose, compareNames, nextPrefix } from '../../../src/runtime/simulation/decide';
import { isFinished, transition } from '../../../src/runtime/simulation/state';
import type { ActorState } from '../../../src/runtime/simulation/state';
import { op } from './fixtures/scenarios';

const enabled = [op('alice', 'read'), op('bob', 'read')];

describe('actor order', () => {
  it('compares code units, not locale or insertion order', () => {
    expect(['b', 'ä', 'a', 'B', 'a:b'].toSorted(compareNames)).toEqual(['B', 'a', 'a:b', 'b', 'ä']);
  });
});

describe('selection', () => {
  it('takes the first enabled operation when none is expected', () => {
    expect(choose(enabled, undefined)).toBe(0);
  });

  it('takes the expected operation', () => {
    expect(choose(enabled, { selected: op('bob', 'read') })).toBe(1);
    expect(choose(enabled, { selected: op('bob', 'read'), enabled })).toBe(1);
  });

  it.each([op('zoe', 'read'), op('bob', 'write'), op('bob', 'read', 2)])(
    'diverges on an operation that is not enabled: %o',
    (selected) => {
      expect(choose(enabled, { selected })).toBe(-1);
    },
  );

  it.each([
    [[op('bob', 'read')]],
    [[op('bob', 'read'), op('alice', 'read')]],
    [[...enabled, op('carol', 'read')]],
    [[op('alice', 'read', 2), op('bob', 'read')]],
  ])('diverges when the enabled operations differ: %o', (recorded) => {
    expect(choose(enabled, { selected: op('bob', 'read'), enabled: recorded })).toBe(-1);
  });

  it('keeps names with separators apart', () => {
    expect(choose([op('a:b', 'c')], { selected: op('a', 'b:c') })).toBe(-1);
  });
});

const decision = (selected: OperationId, ...rest: OperationId[]): Decision => ({
  selected,
  enabled: [selected, ...rest],
  outcome: 'completed',
});
/** A decision that selected the last of its enabled operations. */
const last = (selected: OperationId, ...before: OperationId[]): Decision => ({
  selected,
  enabled: [...before, selected],
  outcome: 'completed',
});

describe('next prefix', () => {
  const [a, b, c] = [op('a', 'x'), op('b', 'x'), op('c', 'x')];

  it.each([[[]], [[decision(a)]], [[last(b, a), last(a)]]])(
    'is none when every alternative was taken: %o',
    (journal) => {
      expect(nextPrefix(journal)).toBeUndefined();
    },
  );

  it('selects the next enabled operation of the deepest decision that has one', () => {
    const journal = [decision(a, b), decision(b, c), last(c, a)];
    const copy = structuredClone(journal);

    expect(nextPrefix(journal)).toEqual([
      { selected: a, enabled: [a, b] },
      { selected: c, enabled: [b, c] },
    ]);
    expect(journal).toEqual(copy);
  });

  it('takes the alternatives of one decision in order', () => {
    const journal: Decision[] = [{ selected: b, enabled: [a, b, c], outcome: 'failed' }];

    expect(nextPrefix(journal)).toEqual([{ selected: c, enabled: [a, b, c] }]);
  });
});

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
