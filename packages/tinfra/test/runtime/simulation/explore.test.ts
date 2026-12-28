import { describe, expect, it } from 'vitest';
import { explore } from '../../../src/runtime/simulation';
import type { Actor, Scenario } from '../../../src/runtime/simulation';
import { limits, never, scenarioOf, short, turn } from './fixtures/scenarios';

const bounded = { ...limits, maxRuns: 1000 };

const one: Actor = async ({ step }) => {
  await step('x', () => 1);
};

const endless: Actor = async ({ checkpoint }) => {
  for (;;) await checkpoint('again');
};

interface Log {
  readonly ran: string[];
}

/**
 * Actors `a`, `b`… with the given number of operations. Each operation writes the name of its actor,
 * and `visited` collects what every run wrote.
 */
function writers(shape: readonly number[]) {
  const visited: string[] = [];
  let setups = 0;
  const scenario: Scenario<Log> = {
    setup: () => {
      setups++;
      return { ran: [] };
    },
    actors: ({ ran }) =>
      Object.fromEntries(
        shape.map((operations, index): [string, Actor] => {
          const name = 'abc'.charAt(index);
          return [
            name,
            async ({ step }) => {
              for (let i = 0; i < operations; i++) await step('write', () => ran.push(name));
            },
          ];
        }),
      ),
    check: ({ ran }) => {
      visited.push(ran.join(''));
    },
  };
  return { scenario, visited, setups: () => setups };
}

/** Every interleaving of the actors, enumerated without the kernel. */
function interleavings(left: readonly number[], prefix = ''): string[] {
  if (left.every((count) => count === 0)) return [prefix];
  return left.flatMap((count, actor) =>
    count === 0
      ? []
      : interleavings(left.with(actor, count - 1), `${prefix}${'abc'.charAt(actor)}`),
  );
}

describe('every order', () => {
  it.each([
    { shape: [1, 1], orders: 2 },
    { shape: [2, 1], orders: 3 },
    { shape: [2, 2], orders: 6 },
    { shape: [3, 2], orders: 10 },
    { shape: [1, 1, 1], orders: 6 },
    { shape: [2, 2, 1], orders: 30 },
    { shape: [2, 2, 2], orders: 90 },
    { shape: [0, 2], orders: 1 },
  ])('visits each order of $shape once', async ({ shape, orders }) => {
    const { scenario, visited } = writers(shape);
    const exploration = await explore(scenario, bounded);
    expect(exploration).toEqual({ status: 'exhausted', runs: orders });
    expect(visited).toHaveLength(orders);
    expect(visited.toSorted()).toEqual(interleavings(shape).toSorted());
  });

  it('follows the operations that depend on what an actor read', async () => {
    const visited: string[] = [];
    const scenario: Scenario<{ set: boolean; ran: string[] }> = {
      setup: () => ({ set: false, ran: [] }),
      actors: (state) => ({
        a: async ({ step }) => {
          const set = await step('read', () => {
            state.ran.push('read');
            return state.set;
          });
          if (!set) await step('again', () => state.ran.push('again'));
        },
        b: async ({ step }) => {
          await step('set', () => {
            state.set = true;
            state.ran.push('set');
          });
        },
      }),
      check: ({ ran }) => {
        visited.push(ran.join(' '));
      },
    };
    expect(await explore(scenario, bounded)).toEqual({ status: 'exhausted', runs: 3 });
    expect(visited).toEqual(['read again set', 'read set again', 'set read']);
  });

  it('runs a scenario without actors once', async () => {
    const { scenario, setups } = writers([]);
    expect(await explore(scenario, bounded)).toEqual({ status: 'exhausted', runs: 1 });
    expect(setups()).toBe(1);
  });

  it('sets up the state and creates the actors anew for each run', async () => {
    const states: object[] = [];
    const scenario: Scenario<object> = {
      setup: () => ({}),
      actors: (state) => {
        states.push(state);
        return { a: one, b: one };
      },
      check: () => {},
    };
    await explore(scenario, bounded);
    expect(states).toHaveLength(2);
    expect(new Set(states).size).toBe(2);
  });
});

describe('limits', () => {
  it.each([
    { maxRuns: 1, status: 'run_limit' },
    { maxRuns: 3, status: 'run_limit' },
    { maxRuns: 5, status: 'run_limit' },
    { maxRuns: 6, status: 'exhausted' },
  ])('ends as $status after $maxRuns of 6 orders', async ({ maxRuns, status }) => {
    const { scenario, setups } = writers([2, 2]);
    const exploration = await explore(scenario, { ...limits, maxRuns });
    expect(exploration).toEqual({ status, runs: maxRuns });
    expect(setups()).toBe(maxRuns);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects a maximum of %s runs before setup',
    async (maxRuns) => {
      const { scenario, setups } = writers([1]);
      await expect(explore(scenario, { ...limits, maxRuns })).rejects.toThrow(RangeError);
      expect(setups()).toBe(0);
    },
  );
});

describe('stopping', () => {
  it('returns the first failed run and starts no other', async () => {
    const { scenario, setups } = writers([1, 1, 1]);
    const failing: Scenario<Log> = {
      ...scenario,
      check: ({ ran }) => {
        if (ran.join('') === 'acb') throw new Error('second order');
      },
    };
    const exploration = await explore(failing, bounded);
    expect(exploration).toMatchObject({
      status: 'failed',
      runs: 2,
      failure: { status: 'check_failed' },
    });
    expect(setups()).toBe(2);
  });

  it('ends as diverged when the scenario changes by itself', async () => {
    let actorsCreated = 0;
    const scenario: Scenario<null> = {
      setup: () => null,
      actors: () => {
        const second = ++actorsCreated === 1 ? 'q' : 'r';
        return {
          a: async ({ step }) => {
            await step('p', () => 1);
            await step(second, () => 1);
          },
          b: one,
        };
      },
      check: () => {},
    };
    expect(await explore(scenario, bounded)).toMatchObject({
      status: 'failed',
      runs: 2,
      failure: { status: 'diverged' },
    });
  });

  it('stops at a run that reaches the step limit', async () => {
    const exploration = await explore(scenarioOf({ a: endless }), { ...bounded, maxSteps: 5 });
    expect(exploration).toMatchObject({
      status: 'failed',
      runs: 1,
      failure: { status: 'step_limit' },
    });
  });

  it('stops at a run that stalls', async () => {
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', never);
      },
      b: one,
    });
    expect(await explore(scenario, { ...short, maxRuns: 10 })).toMatchObject({
      status: 'failed',
      runs: 1,
      failure: { status: 'stalled' },
    });
  });
});

describe('cancellation', () => {
  it('makes no run when the signal is already aborted', async () => {
    const { scenario, setups } = writers([1, 1]);
    const exploration = await explore(scenario, { ...bounded, signal: AbortSignal.abort() });
    expect(exploration).toEqual({ status: 'cancelled', runs: 0 });
    expect(setups()).toBe(0);
  });

  it('counts the run the signal cancels', async () => {
    const controller = new AbortController();
    const { scenario, setups } = writers([1, 1, 1]);
    const exploration = await explore(
      {
        ...scenario,
        setup: async () => {
          const state = await scenario.setup();
          if (setups() === 2) controller.abort();
          return state;
        },
      },
      { ...bounded, signal: controller.signal },
    );
    expect(exploration).toEqual({ status: 'cancelled', runs: 2 });
    expect(setups()).toBe(2);
  });

  it('starts no run when the signal aborts between runs', async () => {
    const controller = new AbortController();
    const { scenario, setups } = writers([1, 1]);
    const exploration = await explore(
      // The run has its result before the next event-loop turn, when the signal aborts.
      { ...scenario, check: () => void turn().then(() => controller.abort()) },
      { ...bounded, signal: controller.signal },
    );
    expect(exploration).toEqual({ status: 'cancelled', runs: 1 });
    expect(setups()).toBe(1);
  });
});
