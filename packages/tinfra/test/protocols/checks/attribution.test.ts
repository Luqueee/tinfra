import { describe, expect, it } from 'vitest';
import { idempotency, resilience } from '../../../src/protocols/checks';
import type { TransportError } from '../../../src/protocols/checks';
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

/** Answers `value` once a fault is armed, and records what was asked about it. */
async function faulted(value: unknown) {
  const asked: unknown[] = [];
  let runs = 0;
  let verified = 0;
  const error = await failure(
    resilience({
      ...plain,
      faults: fake(first('failed')).fault,
      run: () => (++runs === 1 ? answer(200) : value),
      retryOnce: (attempt) => {
        asked.push(attempt.kind === 'transport' ? attempt.error : attempt.kind);
        return false;
      },
      verify: () => ++verified > 0,
    }),
  );
  return { asked, verified, verdict: error.report.verdict, cause: error.cause };
}

const mark = (kind: string) => ({ '~outcome': { kind, label: kind } });

describe.concurrent('an attempt without a response of the application', () => {
  it('is given to `retryOnce` when it is a whole transport error that was returned', async () => {
    const lost: TransportError = noResponse('connection_refused');
    const seen = await faulted(lost);
    expect(seen.asked).toEqual([lost]);
    expect(seen.asked[0]).toBe(lost);
    expect(seen.cause).toBe(lost);
    // Only the reference was verified: the final attempt has no result.
    expect([seen.verdict, seen.verified]).toEqual(['failed', 1]);
  });

  it.each([
    [{ '~outcome': { kind: 'transport', code: 'dns', label: 'no dns' } }, 'failed'],
    [mark('unclassified'), 'failed'],
    [mark('cancelled'), 'incomplete'],
  ])('asks for no retry and no verification of %o', async (value, verdict) => {
    expect(await faulted(value)).toMatchObject({ asked: [], verified: 1, verdict });
  });

  it.each([
    ['unclassified', 'failed'],
    ['cancelled', 'incomplete'],
  ])('is not verified among duplicates when it is %s', async (kind, verdict) => {
    const modes: string[] = [];
    let runs = 0;
    const error = await failure(
      idempotency({
        ...plain,
        run: () => (++runs === 1 ? 1 : mark(kind)),
        verify: ({ mode }) => void modes.push(mode),
      }),
    );
    expect([error.report.verdict, modes]).toEqual([verdict, ['single']]);
  });

  it('says nothing about the application when the reference was cancelled', async () => {
    let verified = 0;
    const error = await failure(
      idempotency({ ...plain, run: () => mark('cancelled'), verify: () => ++verified > 0 }),
    );
    expect([error.report.verdict, verified]).toEqual(['incomplete', 0]);
  });
});

describe.concurrent('a callback of the test that throws', () => {
  it.each([false, 0, null, undefined])('keeps %s as the cause', async (thrown) => {
    const check = idempotency({
      ...plain,
      run: () => 1,
      given: () => {
        throw thrown;
      },
    });
    const error: unknown = await check.catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'scenario_failed' });
    expect(Object.hasOwn(Object(error), 'cause')).toBe(true);
    expect(Object(error).cause).toBe(thrown);
  });
});
