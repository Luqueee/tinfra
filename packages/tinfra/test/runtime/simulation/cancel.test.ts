import { describe, expect, it } from 'vitest';
import { run } from '../../../src/runtime/simulation';
import type { Actor } from '../../../src/runtime/simulation';
import { limits, never, scenarioOf, short, summary, turn } from './fixtures/scenarios';

/** Records the name of the error each actor is rejected with. */
function reporting(told: string[], name: string, execute: (signal: AbortSignal) => unknown): Actor {
  return async ({ step }) => {
    try {
      await step('x', execute);
    } catch (error) {
      told.push(`${name} ${error instanceof Error ? error.name : 'other'}`);
    }
  };
}

function rejectOnAbort(signal: AbortSignal) {
  return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
}

describe('cancellation', () => {
  it('aborts the operation, starts no other and tells the actors in order', async () => {
    const controller = new AbortController();
    const told: string[] = [];
    let aborted = false;
    let started = 0;
    const scenario = scenarioOf({
      d: reporting(told, 'd', () => started++),
      a: reporting(told, 'a', (signal) => {
        signal.addEventListener('abort', () => (aborted = true));
        const stopped = rejectOnAbort(signal);
        controller.abort();
        return stopped;
      }),
      b: reporting(told, 'b', () => started++),
    });
    const result = await run(scenario, [], { ...limits, signal: controller.signal });
    expect(summary(result)).toMatchObject({
      status: 'cancelled',
      outcomes: ['pending'],
      unfinished: [],
    });
    expect(aborted).toBe(true);
    expect(started).toBe(0);
    expect(told).toEqual(['a RunEndedError', 'b RunEndedError', 'd RunEndedError']);
  });

  it('does not call setup when the signal is already aborted', async () => {
    let called = false;
    const scenario = {
      ...scenarioOf({}),
      setup: () => {
        called = true;
        return null;
      },
    };
    const result = await run(scenario, [], { ...limits, signal: AbortSignal.abort() });
    expect(result).toEqual({ status: 'cancelled', journal: [], unfinished: [] });
    expect(called).toBe(false);
  });

  it('cancels a setup in progress and never creates the actors', async () => {
    const controller = new AbortController();
    const resolvers: (() => void)[] = [];
    let created = false;
    const scenario = {
      setup: () =>
        new Promise<null>((resolve) => {
          resolvers.push(() => resolve(null));
          controller.abort();
        }),
      actors: () => {
        created = true;
        return {};
      },
      check: () => {},
    };
    const result = await run(scenario, [], { ...limits, signal: controller.signal });
    for (const resolve of resolvers) resolve();
    await turn();
    expect(result.status).toBe('cancelled');
    expect(created).toBe(false);
  });

  it('survives an actor that catches everything and retries', async () => {
    const controller = new AbortController();
    let requests = 0;
    const stubborn: Actor = async ({ step }) => {
      for (;;) {
        requests++;
        await step('x', () => requests).catch(() => {});
        if (requests === 3) controller.abort();
      }
    };
    const result = await run(scenarioOf({ a: stubborn }), [], {
      maxSteps: 1_000_000,
      stallTimeoutMs: 5000,
      signal: controller.signal,
    });
    // A real timer is the subject: the actor must not have starved the event loop.
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(result).toMatchObject({ status: 'cancelled', unfinished: ['a'] });
    // Three answered, one rejected, and the last never settles.
    expect(requests).toBeLessThanOrEqual(5);
  });
});

const stuck: Actor = async ({ step }) => {
  await step('x', () => 1).catch(never);
};

describe('cleanup', () => {
  it('tells an actor running its own code at its next request, then stops answering', async () => {
    const controller = new AbortController();
    const seen: string[] = [];
    const scenario = scenarioOf({
      a: async ({ step }) => {
        controller.abort();
        await step('x', () => 1).catch(() => seen.push('rejected'));
        await step('y', () => 1).finally(() => seen.push('answered'));
      },
    });
    const result = await run(scenario, [], { ...limits, signal: controller.signal });
    expect(seen).toEqual(['rejected']);
    expect(result).toMatchObject({ status: 'cancelled', journal: [], unfinished: ['a'] });
  });

  it('waits for an actor to clean up', async () => {
    let cleaned = false;
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', () => 1).catch(async () => {
          await turn();
          await turn();
          cleaned = true;
        });
      },
      b: () => {
        throw new Error('b');
      },
    });
    const result = await run(scenario, [], limits);
    expect(cleaned).toBe(true);
    expect(result).toMatchObject({ status: 'actor_failed', actor: 'b', unfinished: [] });
  });

  it('shares one deadline between all the actors that do not finish', async () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const scenario = scenarioOf({
      ...Object.fromEntries(names.map((name) => [name, stuck])),
      z: () => {
        throw new Error('z');
      },
    });
    const started = performance.now();
    const result = await run(scenario, [], { ...limits, stallTimeoutMs: 300 });
    // Eight deadlines in sequence would take 2400 ms.
    expect(performance.now() - started).toBeLessThan(1500);
    expect(result.unfinished).toEqual(names);
  });

  it('tells an actor whose operation ignores the abort', async () => {
    const told: string[] = [];
    const scenario = scenarioOf({ a: reporting(told, 'a', never) });
    const result = await run(scenario, [], short);
    expect(told).toEqual(['a RunEndedError']);
    expect(result).toMatchObject({ status: 'stalled', unfinished: [] });
  });

  it('leaves the returned journal alone when an operation settles later', async () => {
    const resolvers: (() => void)[] = [];
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', () => new Promise<void>((resolve) => resolvers.push(resolve)));
      },
    });
    const result = await run(scenario, [], short);
    const returned = JSON.stringify(result);
    for (const resolve of resolvers) resolve();
    await turn();
    expect(JSON.stringify(result)).toBe(returned);
    expect(result.journal[0]?.outcome).toBe('pending');
  });
});
