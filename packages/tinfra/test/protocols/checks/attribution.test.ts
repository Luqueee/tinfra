import { describe, expect, it } from 'vitest';
import { idempotency } from '../../../src/protocols/checks';
import { answer, failure, fake, noResponse, plain } from './fakes';
import type { Act, Plan } from './fakes';

const MODES = ['single', 'sequential', 'concurrent'] as const;
const FAULT = 'lose the reply of billing';

/**
 * Runs the check with a fault that acts in both duplicates. Every submission is accepted except in
 * `mode`, whose two submissions get `statuses`.
 */
function duplicate(
  statuses: readonly [number, number],
  plan: Plan,
  mode: 'sequential' | 'concurrent' = 'concurrent',
) {
  let scenario = 0;
  const sent = { single: 0, sequential: 0, concurrent: 0 };
  return idempotency({
    ...plain,
    faults: fake(plan).fault,
    given: () => MODES[scenario++] ?? 'single',
    run: ({ data }) => {
      const index = sent[data]++;
      return answer(data === mode ? (statuses[index] ?? 201) : 201);
    },
  });
}

const first = (effect: Act['effect'], unproven = false): Plan => ({
  on: (submission) => (submission === 0 ? { effect, unproven } : undefined),
});

describe.concurrent('a fault excuses an answer', () => {
  it.each([
    ['sequential', 'failed'],
    ['concurrent', 'failed'],
    ['concurrent', 'held'],
  ] as const)('of the %s submission that it %s, and names both', async (mode, effect) => {
    await expect(duplicate([502, 201], first(effect), mode)).resolves.toMatchObject({
      verdict: 'passed',
      injections: 2,
      excused: [{ scenario: `example: ${mode}`, answer: 'submission 1 got 502', fault: FAULT }],
    });
  });

  it('but not one that could come from a bug in the other submission', async () => {
    const error = await failure(duplicate([201, 503], first('failed', true)));
    expect(error.report.verdict).toBe('incomplete');
    expect(error.message).toContain('the answers were got 201 and got 503');
    expect(error.message).toContain(`${FAULT} to excuse submission 2 got 503`);
    expect(error.message).toContain('nothing proves which submission it reached');
  });

  it('and fails when both crash after one fault', async () => {
    for (const unproven of [true, false]) {
      const error = await failure(duplicate([502, 502], first('failed', unproven)));
      expect(error.report.verdict).toBe('failed');
    }
  });

  it('never for a delay that got its reply, nor when nothing held or failed', async () => {
    const error = await failure(duplicate([503, 201], first('applied')));
    expect(error.report.verdict).toBe('failed');
    expect(error.report.excused).toEqual([]);
  });

  it('never for an internal error, and says what reports a failed dependency', async () => {
    const error = await failure(duplicate([500, 201], first('failed')));
    expect(error.report).toMatchObject({
      verdict: 'failed',
      violations: [{ answer: 'got 500', fault: FAULT }],
    });
    expect(error.message).toContain('502, 503 or 504');
  });

  it('gives `verify` what the first injection saw, and nothing in the reference', async () => {
    const seen: unknown[] = [];
    await idempotency({
      ...plain,
      faults: fake(first('failed')).fault,
      run: () => 1,
      verify: ({ mode, fault }) => void seen.push([mode, fault]),
    });
    expect(seen).toEqual([
      ['single', undefined],
      ['sequential', 'seen 0'],
      ['concurrent', 'seen 0'],
    ]);
  });

  it.each([
    ['never applies', {}, 'was not applied to any call'],
    ['cannot say what it covers', { ...first('failed'), uncovered: 'a route used twice' }, 'twice'],
  ])('is incomplete when the fault %s', async (_, plan, said) => {
    const error = await failure(idempotency({ ...plain, faults: fake(plan).fault, run: () => 1 }));
    expect(error.report.verdict).toBe('incomplete');
    expect(error.message).toContain(said);
  });

  it('applies no more injections than the budget, and starts nothing after that', async () => {
    const injected = fake(first('failed'));
    const error = await failure(
      idempotency({
        ...plain,
        faults: injected.fault,
        run: () => 1,
        budget: { maxInjections: 1 },
      }),
    );
    expect(error.report).toMatchObject({ verdict: 'incomplete', injections: 1 });
    expect(error.message).toContain('maxInjections 1 (`budget`)');
    expect(injected.injected).toEqual([0]);
  });

  it('but has no result to verify when it cut the call of the test', async () => {
    let calls = 0;
    const error = await failure(
      idempotency({
        ...plain,
        faults: fake(first('cut')).fault,
        run: () => {
          if (++calls === 2) throw noResponse('connection_lost');
          return 1;
        },
      }),
    );
    expect(error.report.verdict).toBe('failed');
    expect(error.message).toContain('there was no response');
  });
});
