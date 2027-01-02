import { setImmediate as turn, setTimeout as after } from 'node:timers/promises';
import { Effect, Exit, Fiber } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vitest';
import { eventually } from '../../../../src/protocols/checks';
import type { EventuallyOptions } from '../../../../src/protocols/checks';
import { eventuallyEffect } from '../../../../src/protocols/checks/assertion/eventually';

const POLL = 25;

// Time passes only when the test says so, so the number of samples does not depend on the load.
const simulated = (assertion: () => unknown, options: EventuallyOptions) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const exit = Effect.exit(eventuallyEffect(assertion, options));
      const fiber = yield* Effect.forkChild(exit);
      for (let at = 0; at <= options.timeoutMs; at += POLL) {
        yield* Effect.promise(() => turn());
        yield* TestClock.adjust(POLL);
      }
      return yield* Fiber.join(fiber);
    }).pipe(Effect.provide(TestClock.layer())),
  );

const thrownBy = (checked: Promise<unknown>) =>
  checked.then(
    () => undefined,
    (error: unknown) => error,
  );

const late = () => after(80, true);

/** Answers from the script, then repeats its last entry. */
function scripted(...script: (boolean | void)[]) {
  let calls = 0;
  const assertion = () => script[Math.min(calls++, script.length - 1)];
  return { assertion, calls: () => calls };
}

describe.concurrent('eventually', () => {
  it('repeats until the assertion returns true or nothing', async () => {
    const later = scripted(false, false, true);
    await eventually(later.assertion, { timeoutMs: 5000 });
    expect(later.calls()).toBe(3);
    await eventually(async () => {}, { timeoutMs: 5000 });
  });

  it('fails with the last thing it saw, and keeps the error as the cause', async () => {
    const bug = new Error('two invoices');
    const error = await thrownBy(
      eventually(
        () => {
          throw bug;
        },
        { timeoutMs: 60 },
      ),
    );
    expect(error).toMatchObject({ code: 'expectation_failed', cause: bug });
    expect(String(error)).toContain('two invoices');
    await expect(eventually(async () => false, { timeoutMs: 60 })).rejects.toThrow(
      'returned false',
    );
  });

  it('does not take a success that arrives after the deadline', async () => {
    await expect(eventually(late, { timeoutMs: 30 })).rejects.toThrow('within 30ms');
  });

  it('starts the stability window again after a failure', async () => {
    const reset = scripted(true, true, false, true);
    const done = await simulated(reset.assertion, { timeoutMs: 1000, stableForMs: POLL * 4 });
    expect(Exit.isSuccess(done)).toBe(true);
    // Three samples up to the failure, then one that opens a window and four that fill it.
    expect(reset.calls()).toBe(8);
  });

  it('fails when it never holds for long enough in a row', async () => {
    let calls = 0;
    const flapping = () => ++calls % 3 !== 0;
    const done = await simulated(flapping, { timeoutMs: 300, stableForMs: POLL * 6 });
    expect(Exit.isFailure(done) && String(done.cause)).toContain('in a row');
    // The sample that is due at the deadline does not start.
    expect(calls).toBe(12);
  });

  it.each([false, 0, null, undefined])('keeps a thrown %s as the cause', async (thrown) => {
    const error = await thrownBy(
      eventually(
        () => {
          throw thrown;
        },
        { timeoutMs: 30 },
      ),
    );
    expect(error).toMatchObject({ code: 'expectation_failed' });
    expect(error).toHaveProperty('cause');
    expect(Object(error).cause).toBe(thrown);
  });
});

describe.concurrent('eventually, about what it accepts and when it stops', () => {
  it('waits for one attempt before the next', async () => {
    let running = 0;
    let most = 0;
    let calls = 0;
    await eventually(
      async () => {
        most = Math.max(most, ++running);
        await after(POLL * 2);
        running -= 1;
        return ++calls === 3;
      },
      { timeoutMs: 5000 },
    );
    expect(most).toBe(1);
  });

  it.each([
    [{ timeoutMs: 0 }],
    [{ timeoutMs: Number.POSITIVE_INFINITY }],
    [{ timeoutMs: 100, stableForMs: 101 }],
    [{ timeoutMs: 100, stableForMs: -1 }],
    [{ timeoutMs: 10.5 }],
    [{ timeoutMs: 2_147_483_648 }],
    [{ timeoutMs: 100, stableForMs: 0.5 }],
  ])('rejects %o before the first attempt', async (options) => {
    const spy = scripted(true);
    await expect(eventually(spy.assertion, options)).rejects.toMatchObject({
      code: 'scenario_failed',
    });
    expect(spy.calls()).toBe(0);
  });

  it('refuses a value that is not a verdict', async () => {
    // As JavaScript can call it, whatever the types say.
    const wrong: unknown = Reflect.apply(eventually, undefined, [() => 'yes', { timeoutMs: 5000 }]);
    await expect(wrong).rejects.toThrow('must return a boolean or nothing');
  });

  it('stops with the reason of the signal, and attempts nothing afterwards', async () => {
    const controller = new AbortController();
    const reason = new Error('the test stopped');
    let calls = 0;
    const waiting = thrownBy(
      eventually(
        () => {
          if (++calls === 2) controller.abort(reason);
          return false;
        },
        { timeoutMs: 5000, signal: controller.signal },
      ),
    );
    expect(await waiting).toBe(reason);
    await after(POLL * 3);
    expect(calls).toBe(2);
    await expect(
      eventually(() => true, { timeoutMs: 100, signal: controller.signal }),
    ).rejects.toBe(reason);
  });
});

// Not concurrent: a callback that keeps the event loop would delay the timers of other tests.
describe('eventually, when an attempt blocks the event loop', () => {
  it('starts no other attempt and takes no success after the deadline', async () => {
    let calls = 0;
    const blocking = () => {
      calls += 1;
      const until = performance.now() + 40;
      while (performance.now() < until);
      return true;
    };
    await expect(eventually(blocking, { timeoutMs: 10 })).rejects.toThrow('within 10ms');
    expect(calls).toBe(1);
  });
});
