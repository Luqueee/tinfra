import { setImmediate as nextTurn } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { idempotency } from '../../../src/protocols/checks';
import { answer, failure, fake, plain } from './fakes';

const scenarios = (report: { scenarios: readonly { name: string; result: string }[] }) =>
  report.scenarios.map(({ name, result }) => `${name} ${result}`);

describe.concurrent('idempotency', () => {
  it('runs one submission, two in a row and two at once, each on a fresh id', async () => {
    const calls: string[] = [];
    const seen: [string, number][] = [];
    let open = 0;
    let most = 0;
    const report = await idempotency({
      ...plain,
      cases: { small: 7 },
      run: async ({ id, data }) => {
        calls.push(id);
        most = Math.max(most, ++open);
        await nextTurn();
        open -= 1;
        return `${data}`;
      },
      verify: ({ mode, results, state }) => {
        seen.push([mode, results.length]);
        return state === 'state' && results.every((one) => one === '7');
      },
    });
    expect(seen).toEqual([
      ['single', 1],
      ['sequential', 2],
      ['concurrent', 2],
    ]);
    const [single, first, second, third, fourth] = calls;
    expect([first, third]).toEqual([second, fourth]);
    expect(new Set([single, first, third]).size).toBe(3);
    expect(most).toBe(2);
    expect(report.verdict).toBe('passed');
    expect(scenarios(report)).toEqual([
      'small: single passed',
      'small: sequential passed',
      'small: concurrent passed',
    ]);
  });

  it('adds nothing to a reference that `verify` rejects', async () => {
    const error = await failure(idempotency({ ...plain, run: () => 1, verify: () => false }));
    expect(error.code).toBe('check_failed');
    expect(scenarios(error.report)).toEqual([
      'example: single failed',
      'example: sequential not_started',
      'example: concurrent not_started',
    ]);
  });

  it('stops when the reference is not accepted', async () => {
    const check = idempotency({ ...plain, run: () => answer(409) });
    await expect(check).rejects.toMatchObject({ code: 'scenario_failed' });
    await expect(check).rejects.toThrow('got 409');
  });

  it('fails a duplicate that crashes, whatever `verify` says', async () => {
    let calls = 0;
    const error = await failure(
      idempotency({ ...plain, run: () => answer(++calls === 3 ? 500 : 201) }),
    );
    expect(error.report).toMatchObject({
      verdict: 'failed',
      violations: [
        {
          scenario: 'example: sequential',
          stage: 'run',
          submission: 2,
          outcome: 'crashed',
          answer: 'got 500',
        },
      ],
    });
  });

  it('asks for a result when a submission throws its answer', async () => {
    let calls = 0;
    const error = await failure(
      idempotency({
        ...plain,
        run: () => {
          if (++calls === 3) {
            throw Object.assign(new Error('conflict'), { response: answer(409) });
          }
          return answer(201);
        },
      }),
    );
    expect(error.message).toContain('submission 2 got 409: conflict');
    expect(error.message).toContain('.result');
  });
});

describe.concurrent('idempotency limits and cancellation', () => {
  it('is incomplete without cases, and names what a limit left out', async () => {
    const none = await failure(idempotency({ ...plain, cases: {}, run: () => 1 }));
    expect(none.report.verdict).toBe('incomplete');

    const short = await failure(
      idempotency({ ...plain, run: () => 1, budget: { maxScenarios: 1 } }),
    );
    expect(short.code).toBe('check_incomplete');
    expect(short.message).toContain('maxScenarios 1 (`budget`)');
    expect(short.message).toContain(
      'example: sequential (not_started), example: concurrent (not_started)',
    );
  });

  it('refuses a budget above a limit before any work', async () => {
    let calls = 0;
    const check = idempotency({
      ...plain,
      run: () => ++calls,
      budget: { maxInjections: 10 },
      limits: [{ source: 'limits of binding "billing"', budget: { maxInjections: 5 } }],
    });
    await expect(check).rejects.toThrow('limits of binding "billing" allow 5');
    expect(calls).toBe(0);
  });

  it('cancels the running scenario when the time runs out, and releases the fault', async () => {
    const injected = fake();
    let aborted: AbortSignal | undefined;
    const error = await failure(
      idempotency({
        ...plain,
        faults: injected.fault,
        run: ({ signal }) => {
          aborted = signal;
          return new Promise<number>(() => {});
        },
        budget: { timeoutMs: 50 },
      }),
    );
    expect(error.report.verdict).toBe('incomplete');
    expect(error.message).toContain('timeoutMs 50');
    expect(scenarios(error.report)[0]).toBe('example: single interrupted');
    expect(aborted?.aborted).toBe(true);
    expect(injected.released).toBe(1);
  });

  it('rejects with the reason of the signal that the test aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('the test stopped');
    let scenario: AbortSignal | undefined;
    const injected = fake();
    const check = idempotency({
      ...plain,
      faults: injected.fault,
      signal: controller.signal,
      run: ({ signal }) => {
        scenario = signal;
        controller.abort(reason);
        return new Promise<number>(() => {});
      },
    });
    await expect(check).rejects.toBe(reason);
    expect(scenario?.reason).toBe(reason);
    expect(injected.released).toBe(1);
  });

  it('fails alone on a release that fails, and keeps it beside a violation', async () => {
    const stuck = new Error('the route is still broken');
    const broken = fake({ release: () => Promise.reject(stuck) });
    const alone = idempotency({ ...plain, faults: broken.fault, run: () => 1 });
    await expect(alone).rejects.toMatchObject({ code: 'resource_failed', cause: stuck });

    const failed = await failure(
      idempotency({ ...plain, faults: broken.fault, run: () => 1, verify: () => false }),
    );
    expect(failed.code).toBe('check_failed');
    expect(failed.cleanup).toEqual([stuck]);
  });
});
