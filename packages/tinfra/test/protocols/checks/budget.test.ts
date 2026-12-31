import { describe, expect, it } from 'vitest';
import { allowanceOf, DEFAULT_BUDGET } from '../../../src/protocols/checks';
import type { Budget, Limit } from '../../../src/protocols/checks';

const binding = (budget: Budget): Limit => ({ source: 'limits of binding "billing"', budget });
const values = (own?: Budget, limits?: Limit[]) => {
  const { maxScenarios, maxInjections, timeoutMs } = allowanceOf(own, limits);
  return [maxScenarios.value, maxInjections.value, timeoutMs.value];
};

describe.concurrent('allowanceOf', () => {
  it('has the measured defaults, and takes what the check asks for', () => {
    expect(DEFAULT_BUDGET).toEqual({
      maxScenarios: 500,
      maxInjections: 5000,
      timeoutMs: 120_000,
    });
    expect(values()).toEqual([500, 5000, 120_000]);
    expect(values({ maxScenarios: 900, timeoutMs: 300_000 })).toEqual([900, 5000, 300_000]);
  });

  it('takes the lowest limit, which raises no default', () => {
    const limits = [binding({ maxInjections: 50 }), binding({ maxInjections: 20 })];
    expect(values({}, [...limits, binding({ maxScenarios: 9000 })])).toEqual([500, 20, 120_000]);
    expect(values({ maxInjections: 10 }, limits)).toEqual([500, 10, 120_000]);
    expect(values({ maxScenarios: 9000 }, [binding({ maxScenarios: 9000 })])[0]).toBe(9000);
  });

  it('refuses to go above a limit', () => {
    expect(() => allowanceOf({ timeoutMs: 2000 }, [binding({ timeoutMs: 1000 })])).toThrow(
      '`budget` asks for timeoutMs 2000, and the limits of binding "billing" allow 1000.',
    );
  });

  it.each([
    [{ maxScenarios: 0 }],
    [{ maxInjections: 1.5 }],
    [{ timeoutMs: Number.NaN }],
    [{ timeoutMs: -1 }],
    [{ timeoutMs: 1.5 }],
    [{ timeoutMs: 2_147_483_648 }],
  ])('refuses %o from the check or from a limit', (budget) => {
    expect(() => allowanceOf(budget)).toThrow('must be a positive');
    expect(() => allowanceOf({}, [binding(budget)])).toThrow('limits of binding "billing"');
  });
});
