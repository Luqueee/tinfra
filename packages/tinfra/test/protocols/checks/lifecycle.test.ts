import { setTimeout as after } from 'node:timers/promises';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { idempotency, resilience } from '../../../src/protocols/checks';
import type { Fault, FaultArming } from '../../../src/protocols/checks';
import { answer, failure, fake, noResponse, plain } from './fakes';

const thrownBy = (check: Promise<unknown>) =>
  check.then(
    () => undefined,
    (error: unknown) => error,
  );

/** A callback that keeps the event loop, so that no timer can fire while it runs. */
function block(ms: number): true {
  const until = performance.now() + ms;
  while (performance.now() < until);
  return true;
}

const run = () => answer(200);
const noop = () => {};
const stuck = () => new Promise<never>(() => {});
const refuses = () => Promise.reject(new Error('proxy kept'));

describe.concurrent('release failures', () => {
  it('follows the failure of the scenario, which stays first and the cause', async () => {
    const { fault } = fake({ release: refuses });
    const error = await thrownBy(resilience({ ...plain, faults: fault, run: () => answer(500) }));
    expect(error).toBeInstanceOf(AggregateError);
    expect(error).toMatchObject({
      message: 'Execution and cleanup failed',
      cause: { code: 'scenario_failed' },
      errors: [{ code: 'scenario_failed' }, { message: 'proxy kept' }],
    });
  });

  it.each([false, null, 0])('follows a cancellation whose reason is %s', async (reason) => {
    const controller = new AbortController();
    const { fault } = fake({ release: refuses });
    const error = await thrownBy(
      idempotency({
        ...plain,
        faults: fault,
        signal: controller.signal,
        run: () => {
          controller.abort(reason);
          return stuck();
        },
      }),
    );
    expect(error).toMatchObject({ errors: [reason, { message: 'proxy kept' }] });
    expect(Object(error).cause).toBe(reason);
  });

  it('is the failure when nothing else is, also when it rejects with nothing', async () => {
    const { fault } = fake({ release: () => Promise.reject() });
    const error = await thrownBy(idempotency({ ...plain, faults: fault, run }));
    expect(error).toMatchObject({ code: 'resource_failed' });
    expect(Object(error).cause).toBeUndefined();
  });

  it('gives up at the time that all releases share, and says it was not confirmed', async () => {
    const slow = fake({ release: () => after(40) });
    const check = resilience({ ...plain, faults: slow.fault, run, cleanupTimeoutMs: 60 });
    await expect(check).rejects.toThrow('not confirmed');
    expect(slow.released).toBe(2);
  });
});

/** A fault whose arm answers only when the test says so, whatever its signal says. */
function pendingArm(started: (arming: FaultArming, answerArm: () => void) => void) {
  const signals: AbortSignal[] = [];
  let answerArm = noop;
  const answered = new Promise<void>((resolve) => {
    answerArm = resolve;
  });
  const slow = fake({
    arming: (arming) => {
      signals.push(arming.signal);
      started(arming, answerArm);
      return answered;
    },
  });
  return { slow, answerArm, aborted: () => signals.map(({ aborted }) => aborted) };
}

const onAbort = ({ signal }: FaultArming, answerArm: () => void) =>
  signal.addEventListener('abort', answerArm);

describe.concurrent('an arm that is pending when the check stops', () => {
  it('learns it from its signal at the deadline, and is released once', async () => {
    const pending = pendingArm(onAbort);
    let runs = 0;
    const error = await failure(
      idempotency({
        ...plain,
        faults: pending.slow.fault,
        budget: { timeoutMs: 20 },
        run: () => {
          runs += 1;
          return answer(200);
        },
      }),
    );
    expect(error.report.verdict).toBe('incomplete');
    expect(error.cleanup).toEqual([]);
    expect([pending.slow.released, pending.aborted(), runs]).toEqual([1, [true], 0]);
  });

  it('is reported as unconfirmed, and still released when it answers', async () => {
    const pending = pendingArm(() => {});
    const error = await failure(
      idempotency({
        ...plain,
        faults: pending.slow.fault,
        run,
        budget: { timeoutMs: 10 },
        cleanupTimeoutMs: 10,
      }),
    );
    expect(String(error.cleanup)).toContain('not confirmed');
    expect(error.message).toContain('A fault could not be released');
    expect(pending.slow.released).toBe(0);
    pending.answerArm();
    await after(1);
    expect(pending.slow.released).toBe(1);
  });

  it('rejects with the reason of a cancellation and is released once', async () => {
    const controller = new AbortController();
    const reason = new Error('the test stopped');
    const pending = pendingArm((arming, answerArm) => {
      onAbort(arming, answerArm);
      controller.abort(reason);
    });
    const check = idempotency({
      ...plain,
      faults: pending.slow.fault,
      run,
      signal: controller.signal,
    });
    await expect(check).rejects.toBe(reason);
    expect([pending.slow.released, pending.aborted()]).toEqual([1, [true]]);
  });

  it('is never started by a check that was cancelled before', async () => {
    const pending = pendingArm(() => {});
    const reason = new Error('the test stopped');
    const check = idempotency({
      ...plain,
      faults: pending.slow.fault,
      run,
      signal: AbortSignal.abort(reason),
    });
    await expect(check).rejects.toBe(reason);
    expect(pending.aborted()).toEqual([]);
  });
});

/** Takes two injections for one call, so that a budget of one refuses the second. */
const greedy: Fault<string> = {
  arm: async ({ admit }) => ({
    submit: async (_, call) => {
      admit();
      admit();
      return call();
    },
    report: () => ({ injections: [] }),
    release: async () => {},
  }),
};

// Not concurrent: a callback that keeps the event loop would delay the timers of other tests.
describe('work after the check may not go on', () => {
  it.each(['given', 'run', 'verify'] as const)(
    'does not start, nor pass, after a `%s` that blocked past the deadline',
    async (stage) => {
      const calls: string[] = [];
      const mark = (name: string) => {
        calls.push(name);
        if (name === stage) block(40);
      };
      const error = await failure(
        idempotency({
          cases: { example: 1 },
          given: () => mark('given'),
          run: () => answer(mark('run') ?? 200),
          read: () => mark('read'),
          verify: () => mark('verify'),
          budget: { timeoutMs: 20 },
        }),
      );
      expect(error.report.verdict).toBe('incomplete');
      expect(calls.at(-1)).toBe(stage);
      expect(Number.isInteger(error.report.elapsedMs)).toBe(true);
    },
  );

  it('does not replay an attempt after a refused injection', async () => {
    let runs = 0;
    let verified = 0;
    const error = await failure(
      resilience({
        ...plain,
        faults: greedy,
        budget: { maxInjections: 1 },
        run: () => {
          runs += 1;
          return answer(200);
        },
        retryOnce: () => true,
        verify: () => ++verified > 0,
      }),
    );
    expect(error.report.verdict).toBe('incomplete');
    // The control and the first attempt, and `verify` only for the control.
    expect([runs, verified]).toEqual([2, 1]);
  });

  it('does not replay when `retryOnce` cancels the check', async () => {
    const controller = new AbortController();
    const reason = new Error('enough');
    let runs = 0;
    const check = resilience({
      ...plain,
      faults: fake().fault,
      signal: controller.signal,
      run: () => {
        runs += 1;
        return answer(200);
      },
      retryOnce: () => {
        controller.abort(reason);
        return true;
      },
    });
    await expect(check).rejects.toBe(reason);
    expect(runs).toBe(2);
  });
});

describe.concurrent('the evidence of a failed scenario', () => {
  it('keeps both attempts for the test, and prints neither their results nor states', async () => {
    let runs = 0;
    const lost = noResponse('connection_lost');
    const error = await failure(
      resilience({
        ...plain,
        faults: fake({ on: () => ({ effect: 'failed' }) }).fault,
        run: () => {
          runs += 1;
          if (runs === 3) throw lost;
          return answer(runs === 2 ? 503 : 200);
        },
        read: () => ({ secret: `s3cret-${runs}` }),
        retryOnce: () => true,
      }),
    );
    expect(error.report.verdict).toBe('failed');
    expect(error.cause).toBe(lost);
    expect(error.traces).toMatchObject([
      {
        scenario: 'example: faulted',
        attempts: [
          { submission: 0, outcome: { kind: 'crashed' }, state: { secret: 's3cret-2' } },
          { submission: 1, outcome: { kind: 'transport' }, error: lost },
        ],
      },
    ]);
    expect(error.traces[0]?.attempts.map(({ durationMs }) => durationMs % 1)).toEqual([0, 0]);
    expect(`${JSON.stringify(error)}${inspect(error, { depth: 8 })}`).not.toContain('s3cret');
  });
});
