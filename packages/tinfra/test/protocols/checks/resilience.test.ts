import { describe, expect, it } from 'vitest';
import { resilience } from '../../../src/protocols/checks';
import type { Attempt, Fault } from '../../../src/protocols/checks';
import { answer, failure, fake, noResponse, plain } from './fakes';
import type { Act, Plan } from './fakes';

const act =
  (effect: Act['effect']): NonNullable<Plan['on']> =>
  () => ({ effect });

/** The control answers 201; the faulted scenario gets each step, a response or a thrown error. */
function application(...steps: (number | Error)[]) {
  let calls = 0;
  return () => {
    const step = calls++ === 0 ? 201 : steps[calls - 2];
    if (step instanceof Error) throw step;
    return answer(step ?? 201);
  };
}

const scenarios = (report: { scenarios: readonly { name: string; result: string }[] }) =>
  report.scenarios.map(({ name, result }) => `${name} ${result}`);

const faulted = (effect: Act['effect'] = 'failed') => fake({ on: act(effect) }).fault;

/** A connection lost on the first attempt, which a replay gets past. */
const replayed = (effect: Act['effect']) =>
  resilience({
    ...plain,
    faults: faulted(effect),
    run: application(noResponse('connection_lost'), 201),
    retryOnce: () => true,
  });

describe.concurrent('resilience', () => {
  it('runs a control that injects nothing, then the case under the fault', async () => {
    const injected = fake({ on: act('failed') });
    const seen: unknown[] = [];
    const ids: string[] = [];
    const report = await resilience({
      ...plain,
      faults: injected.fault,
      run: ({ id }) => {
        ids.push(id);
        return answer(201);
      },
      verify: ({ attempts, result, fault }) => {
        seen.push([attempts.length, result.status, fault]);
      },
    });
    expect(seen).toEqual([
      [1, 201, undefined],
      [1, 201, 'seen 0'],
    ]);
    expect(injected.injected).toEqual([0]);
    expect(injected.released).toBe(2);
    expect(new Set(ids).size).toBe(2);
    expect(scenarios(report)).toEqual(['example: control passed', 'example: faulted passed']);
  });

  it('injects nothing into a case whose control fails', async () => {
    const injected = fake({ on: act('failed') });
    const error = await failure(
      resilience({ ...plain, faults: injected.fault, run: () => 1, verify: () => false }),
    );
    expect(scenarios(error.report)).toEqual([
      'example: control failed',
      'example: faulted not_started',
    ]);
    expect(injected.injected).toEqual([]);
  });
});

describe.concurrent('a replay', () => {
  it('sends the same intent once more when `retryOnce` returns true', async () => {
    const late = noResponse('timeout');
    const asked: Attempt<Response, string>[] = [];
    const ids: string[] = [];
    let reads = 0;
    const answers = application(late, 201);
    const report = await resilience({
      ...plain,
      faults: faulted('held'),
      run: ({ id }) => {
        ids.push(id);
        return answers();
      },
      read: () => `read ${++reads}`,
      retryOnce: (attempt) => {
        asked.push(attempt);
        return true;
      },
      verify: ({ attempts, state }) => attempts.length === 1 || state === 'read 3',
    });
    expect(report.verdict).toBe('passed');
    const durationMs: unknown = expect.any(Number);
    expect(asked).toEqual([{ kind: 'transport', error: late, state: 'read 2', durationMs }]);
    // The error of the adapter, with its phase and its cause, not a copy.
    expect(asked[0]?.kind === 'transport' && asked[0].error).toBe(late);
    expect(ids[1]).toBe(ids[2]);
  });

  it.each(['timeout', 'connection_refused', 'dns'] as const)(
    'lets a replay clear %s',
    async (code) => {
      const report = await resilience({
        ...plain,
        faults: faulted(),
        run: application(noResponse(code), 201),
        retryOnce: () => true,
      });
      expect(report.verdict).toBe('passed');
    },
  );

  it('lets a replay clear a lost connection only when the fault cut it', async () => {
    const cut = await replayed('cut');
    expect(cut.excused).toMatchObject([{ answer: 'submission 1 no response (connection_lost)' }]);

    const error = await failure(replayed('failed'));
    expect(error.report.verdict).toBe('failed');
    expect(error.message).toContain('no response (connection_lost)');
  });

  it('fails a missing last response with the history, and verifies nothing made up', async () => {
    let verified = 0;
    const error = await failure(
      resilience({
        ...plain,
        faults: faulted('held'),
        run: application(502, noResponse('timeout')),
        retryOnce: () => true,
        verify: () => {
          verified += 1;
        },
      }),
    );
    expect(verified).toBe(1);
    expect(error.message).toContain('got 502 and no response (timeout)');
  });
});

describe.concurrent('a replay that does not clear', () => {
  it('excuses a crash of the first attempt that the fault caused, not one of the replay', async () => {
    const recovered = await resilience({
      ...plain,
      faults: faulted(),
      run: application(502, 201),
      retryOnce: () => true,
    });
    expect(recovered.excused).toHaveLength(1);
    const error = await failure(
      resilience({
        ...plain,
        faults: fake({ on: (n) => (n === 0 ? { effect: 'failed' } : undefined) }).fault,
        run: application(502, 500),
        retryOnce: () => true,
      }),
    );
    expect(error.report).toMatchObject({ verdict: 'failed', violations: [{ submission: 2 }] });
  });

  it('does not ask `retryOnce` about an error that is not a response', async () => {
    let asked = 0;
    const error = await failure(
      resilience({
        ...plain,
        faults: faulted(),
        run: application(new TypeError('cannot read `id` of undefined')),
        retryOnce: () => ++asked > 0,
      }),
    );
    expect(asked).toBe(0);
    expect(error.message).toContain('cannot read `id` of undefined');
  });

  it('replays only for `true`', async () => {
    let calls = 0;
    const scenario = {
      ...plain,
      faults: faulted(),
      run: () => {
        calls++;
        return answer(201);
      },
      retryOnce: () => false,
    };
    // As JavaScript can answer, whatever the types say.
    Reflect.set(scenario, 'retryOnce', () => 'yes');
    await resilience(scenario);
    expect(calls).toBe(2);
  });
});

describe.concurrent('discovery and budgets', () => {
  it('plays one scenario for each fault that the control discovered', async () => {
    const found: Fault<string>[] = [faulted(), faulted('held')];
    const report = await resilience({
      ...plain,
      cases: { first: 1, second: 2 },
      faults: fake({ found }).fault,
      run: () => 1,
    });
    expect(scenarios(report)).toEqual([
      'first: control passed',
      'second: control passed',
      'first: fault 1 passed',
      'first: fault 2 passed',
      'second: fault 1 passed',
      'second: fault 2 passed',
    ]);

    const none = await failure(
      resilience({ ...plain, faults: fake({ found: [] }).fault, run: () => 1 }),
    );
    expect(none.report.verdict).toBe('incomplete');
    expect(none.message).toContain('no call that a fault could break');
  });

  it('counts scenarios and injections once for the whole check', async () => {
    const found = [faulted(), faulted(), faulted()];
    const short = await failure(
      resilience({
        ...plain,
        faults: fake({ found }).fault,
        run: () => 1,
        budget: { maxScenarios: 2 },
      }),
    );
    expect(scenarios(short.report)).toEqual([
      'example: control passed',
      'example: fault 1 passed',
      'example: fault 2 not_started',
      'example: fault 3 not_started',
    ]);
    expect(short.report.verdict).toBe('incomplete');
  });
});

describe.concurrent('discovery that is only partial', () => {
  it('plays what was found and is incomplete for what was not covered', async () => {
    const found: Fault<string>[] = [faulted()];
    const partial = fake({ found, uncovered: 'a route used twice' });
    const error = await failure(resilience({ ...plain, faults: partial.fault, run: () => 1 }));
    expect(error.report.verdict).toBe('incomplete');
    expect(error.message).toContain('a route used twice');
    expect(scenarios(error.report)).toEqual(['example: control passed', 'example: fault 1 passed']);
  });
});
