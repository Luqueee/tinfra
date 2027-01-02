import { setImmediate as turn } from 'node:timers/promises';
import { Effect, Fiber } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vitest';
import { idempotency, resilience } from '../../../../src/protocols/checks';
import { resilienceEffect } from '../../../../src/protocols/checks/engine/resilience/check';
import { answer, failure, fake, plain } from '../fakes';

const thrownBy = (check: Promise<unknown>) =>
  check.then(
    () => undefined,
    (error: unknown) => error,
  );

/** A release that keeps the event loop, so that no timer can fire while it runs. */
const block = async (ms: number) => {
  const until = performance.now() + ms;
  while (performance.now() < until);
};

const run = () => answer(200);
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

  it('follows a cancellation whose reason is the failure of another check', async () => {
    const other = await failure(idempotency({ ...plain, run, verify: () => false }));
    const controller = new AbortController();
    const { fault } = fake({ release: refuses });
    const error = await thrownBy(
      idempotency({
        ...plain,
        faults: fault,
        signal: controller.signal,
        run: () => {
          controller.abort(other);
          return stuck();
        },
      }),
    );
    expect(error).toMatchObject({ errors: [other, { message: 'proxy kept' }] });
    expect(Object(error).cause).toBe(other);
  });

  it('gives up at the time that all releases share, and says it was not confirmed', async () => {
    // A barrier and a test clock: the test says how long each release takes.
    const releases: (() => void)[] = [];
    const slow = fake({
      on: () => ({ effect: 'applied' }),
      release: () => new Promise<void>((done) => void releases.push(done)),
    });
    const cleanup: unknown[] = [];
    const scenario = { ...plain, faults: slow.fault, run, cleanupTimeoutMs: 60 };
    const releaseAfter40 = (at: number) =>
      Effect.gen(function* () {
        yield* Effect.promise(async () => {
          while (releases.length <= at) await turn();
        });
        yield* TestClock.adjust(40);
        releases[at]?.();
      });
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(resilienceEffect(scenario, cleanup));
        yield* releaseAfter40(0);
        yield* releaseAfter40(1);
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(TestClock.layer())),
    );
    expect(cleanup).toMatchObject([{ code: 'timeout' }]);
    expect(String(cleanup)).toContain('within the 20ms left');
  });
});

// Not concurrent: a release that keeps the event loop would delay the timers of other tests.
describe('a release that keeps the event loop', () => {
  it('does not take a release that blocked past the cleanup time as confirmed', async () => {
    const { fault } = fake({ release: () => block(40) });
    const check = idempotency({ ...plain, faults: fault, run, cleanupTimeoutMs: 10 });
    await expect(check).rejects.toThrow('not confirmed');
  });

  it('keeps that evidence when the release also outlasted the exploration', async () => {
    const slow = fake({ release: () => block(250) });
    const error = await failure(
      idempotency({
        ...plain,
        faults: slow.fault,
        run,
        budget: { timeoutMs: 200 },
        cleanupTimeoutMs: 10,
      }),
    );
    expect(error.report.verdict).toBe('incomplete');
    expect(String(error.cleanup)).toContain('not confirmed');
    expect(slow.released).toBe(1);
  });
});
