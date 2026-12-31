import { describe, expect, it } from 'vitest';
import {
  allowanceOf,
  DEFAULT_BUDGET,
  idempotency,
  resilience,
} from '../../../src/protocols/checks';
import type { Budget, CheckError, Limit } from '../../../src/protocols/checks';
import { answer, failure, fake, noResponse, plain } from './fakes';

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

/** Runs a check whose time budget ends while `hang` is still open, and ends the hang afterwards. */
async function cutShort(check: (hang: () => Promise<never>) => Promise<unknown>) {
  const held: ((reason: Error) => void)[] = [];
  const hang = () => new Promise<never>((_, reject) => void held.push(reject));
  try {
    return await failure(check(hang));
  } finally {
    for (const reject of held) reject(new Error('the test ended'));
  }
}

const shortBudget = { timeoutMs: 250 };
const ok = () => answer(200);
const outlastsTheBudget = () => new Promise<void>((resolve) => setTimeout(resolve, 500));

/** The control answers 200, and the calls after it take these turns. */
function turns(hang: () => Promise<never>, ...later: (() => unknown)[]) {
  let calls = 0;
  return () => {
    calls += 1;
    return calls === 1 ? answer(200) : (later[calls - 2] ?? hang)();
  };
}

const violations = (error: CheckError) => [error.report.verdict, error.message] as const;

describe.concurrent('a check whose time ends after an HTTP 500', () => {
  it('fails when the second submission of `idempotency` never answers', async () => {
    const error = await cutShort((hang) =>
      idempotency({ ...plain, budget: shortBudget, run: turns(hang, () => answer(500)) }),
    );
    const [verdict, message] = violations(error);
    expect(verdict).toBe('failed');
    expect(message).toContain('got 500');
    expect(message).toContain('timeoutMs');
  });

  it('fails when the replay of `resilience` never answers', async () => {
    const error = await cutShort((hang) =>
      resilience({
        ...plain,
        budget: shortBudget,
        faults: fake().fault,
        retryOnce: () => true,
        run: turns(hang, () => answer(500)),
      }),
    );
    expect(violations(error)[0]).toBe('failed');
    expect(error.message).toContain('got 500');
  });

  it('fails when `read` never answers after it', async () => {
    const error = await cutShort((hang) => {
      let reads = 0;
      return resilience({
        ...plain,
        budget: shortBudget,
        faults: fake().fault,
        run: turns(hang, () => answer(500)),
        read: () => (++reads === 1 ? 0 : hang()),
      });
    });
    expect(violations(error)[0]).toBe('failed');
    expect(error.message).toContain('got 500');
  });

  it('fails when the time ends while the fault is being released', async () => {
    let releases = 0;
    const faults = fake({
      release: () => (++releases === 1 ? Promise.resolve() : outlastsTheBudget()),
    }).fault;
    const error = await cutShort((hang) =>
      idempotency({
        ...plain,
        budget: shortBudget,
        faults,
        run: turns(
          hang,
          () => answer(500),
          () => answer(200),
        ),
      }),
    );
    expect(violations(error)[0]).toBe('failed');
  });

  it('names the second of two at once when the first never answers', async () => {
    const error = await cutShort((hang) =>
      idempotency({
        ...plain,
        budget: shortBudget,
        run: turns(hang, ok, ok, hang, () => answer(500)),
      }),
    );
    expect(violations(error)[0]).toBe('failed');
    expect(error.message).toContain('submission 2 got 500');
  });

  it.each([
    ['idempotency', idempotency],
    ['resilience', resilience],
  ] as const)(
    'keeps the rejected reference of `%s` when the time ends while its fault is released',
    async (_, check) => {
      const faults = fake({ release: outlastsTheBudget }).fault;
      const checked = check({ ...plain, budget: shortBudget, faults, run: () => answer(500) });
      await expect(checked).rejects.toMatchObject({ code: 'scenario_failed' });
      await expect(checked).rejects.toThrow('got 500');
    },
  );
});

describe.concurrent('a check whose time ends before an answer is proven wrong', () => {
  it('is incomplete when a replay could still clear the lost answer', async () => {
    const error = await cutShort((hang) =>
      resilience({
        ...plain,
        budget: shortBudget,
        faults: fake().fault,
        retryOnce: () => true,
        run: turns(hang, () => {
          throw noResponse('timeout');
        }),
      }),
    );
    expect(error.report.verdict).toBe('incomplete');
  });

  it('is incomplete when a fault may explain the 502', async () => {
    const lost = fake({
      on: (submission) => (submission === 0 ? { effect: 'failed' } : undefined),
    });
    const error = await cutShort((hang) =>
      resilience({
        ...plain,
        budget: shortBudget,
        faults: lost.fault,
        retryOnce: () => true,
        run: turns(hang, () => answer(502)),
      }),
    );
    expect(error.report.verdict).toBe('incomplete');
  });
});
