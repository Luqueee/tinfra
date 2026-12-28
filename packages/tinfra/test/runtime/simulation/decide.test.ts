import { describe, expect, it } from 'vitest';
import { choose, compareNames } from '../../../src/runtime/simulation/decide';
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
