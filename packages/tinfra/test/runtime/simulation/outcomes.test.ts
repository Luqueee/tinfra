import { describe, expect, it } from 'vitest';
import { run } from '../../../src/runtime/simulation';
import type { Actor } from '../../../src/runtime/simulation';
import {
  limits,
  never,
  op,
  pick,
  scenarioOf,
  short,
  show,
  summary,
  turn,
} from './fixtures/scenarios';

const one: Actor = async ({ step }) => {
  await step('x', () => 1);
};

/** A promise and the function that resolves it. */
function gate() {
  const resolvers: (() => void)[] = [];
  const opened = new Promise<void>((resolve) => resolvers.push(resolve));
  return { opened, open: () => resolvers[0]?.() };
}

describe('divergence', () => {
  it('starts nothing for an unknown operation', async () => {
    let started = false;
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', () => {
          started = true;
        });
      },
    });
    const result = await run(scenario, pick(op('zoe', 'x')), limits);
    expect(result).toMatchObject({
      status: 'diverged',
      expected: { selected: op('zoe', 'x') },
      enabled: [op('a', 'x')],
      journal: [],
    });
    expect(started).toBe(false);
  });

  it('does not start an operation whose alternatives changed', async () => {
    const expected = [{ selected: op('a', 'x'), enabled: [op('a', 'x')] }];
    const result = await run(scenarioOf({ a: one, b: one }), expected, limits);
    expect(result).toMatchObject({ status: 'diverged', journal: [] });
  });

  it('diverges when expected decisions are left over', async () => {
    const result = await run(scenarioOf({ a: one }), pick(op('a', 'x'), op('a', 'y')), limits);
    expect(result).toMatchObject({
      status: 'diverged',
      expected: { selected: op('a', 'y') },
      enabled: [],
    });
    expect(show(result.journal)).toEqual(['a.x:1']);
  });
});

describe('failures of the scenario', () => {
  it('completes after an asynchronous check accepts the state', async () => {
    const result = await run({ ...scenarioOf({ a: one }), check: () => turn() }, [], limits);
    expect(summary(result)).toMatchObject({
      status: 'completed',
      journal: ['a.x:1'],
      unfinished: [],
    });
  });

  it('reports a failed setup, also from the actors', async () => {
    const error = new Error('setup');
    const failing = () => {
      throw error;
    };
    const fromSetup = await run({ ...scenarioOf({}), setup: failing }, [], limits);
    const fromActors = await run({ ...scenarioOf({}), actors: failing }, [], limits);
    for (const result of [fromSetup, fromActors])
      expect(result).toEqual({ status: 'setup_failed', error, journal: [], unfinished: [] });
  });

  it('stops at the first failed actor without calling check', async () => {
    const error = new Error('early');
    let checked = false;
    const scenario = {
      ...scenarioOf({
        a: () => {
          throw error;
        },
        b: one,
      }),
      check: () => {
        checked = true;
      },
    };
    const result = await run(scenario, [], limits);
    expect(result).toEqual({
      status: 'actor_failed',
      actor: 'a',
      error,
      journal: [],
      unfinished: [],
    });
    expect(checked).toBe(false);
  });

  it('reports a broken property with the whole journal', async () => {
    const error = new Error('broken');
    const scenario = {
      ...scenarioOf({ a: one, b: one }),
      check: async () => {
        throw error;
      },
    };
    const result = await run(scenario, [], limits);
    expect(result).toMatchObject({ status: 'check_failed', error });
    expect(show(result.journal)).toEqual(['a.x:1', 'b.x:1']);
  });
});

const endless: Actor = async ({ step }) => {
  for (;;) await step('x', () => 1);
};

describe('limits', () => {
  it('stops an endless actor after the maximum number of decisions', async () => {
    const result = await run(scenarioOf({ a: endless }), [], { ...limits, maxSteps: 5 });
    expect(result).toMatchObject({ status: 'step_limit', unfinished: [] });
    expect(result.journal).toHaveLength(5);
  });

  it.each([
    { maxSteps: 0 },
    { maxSteps: 1.5 },
    { stallTimeoutMs: 0 },
    { stallTimeoutMs: -1 },
    { stallTimeoutMs: Number.NaN },
  ])('rejects %o before setup', async (invalid) => {
    let called = false;
    const scenario = {
      ...scenarioOf({}),
      setup: () => {
        called = true;
        return null;
      },
    };
    await expect(run(scenario, [], { ...limits, ...invalid })).rejects.toThrow(RangeError);
    expect(called).toBe(false);
  });
});

describe('stalls', () => {
  it('names the actor of a circular wait', async () => {
    const forA = gate();
    const forB = gate();
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', () => 1);
        await forB.opened;
        forA.open();
      },
      b: async ({ step }) => {
        await step('x', () => 1);
        await forA.opened;
        forB.open();
      },
    });
    const result = await run(scenario, [], short);
    expect(summary(result)).toMatchObject({ status: 'stalled', phase: 'actor', actor: 'a' });
    expect(result.unfinished).toEqual(['a']);
  });

  it('stalls on an operation waiting for a lock held by a waiting actor', async () => {
    let held = Promise.resolve();
    const acquire = async () => {
      const previous = held;
      const next = gate();
      held = next.opened;
      await previous;
      return next.open;
    };
    const locked: Actor = async ({ step }) => {
      const release = await step('lock', acquire);
      await step('update', () => 1);
      release();
    };
    const scenario = scenarioOf({ alice: locked, bob: locked });
    const result = await run(scenario, pick(op('alice', 'lock'), op('bob', 'lock')), short);
    expect(summary(result)).toMatchObject({ status: 'stalled', phase: 'operation', actor: 'bob' });
  });

  it('keeps the unsettled operation in the journal as pending', async () => {
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', never);
      },
    });
    const result = await run(scenario, [], short);
    expect(summary(result)).toMatchObject({
      status: 'stalled',
      journal: ['a.x:1'],
      outcomes: ['pending'],
    });
  });

  it.each(['setup', 'check'] as const)('names the phase %s', async (phase) => {
    const result = await run({ ...scenarioOf({}), [phase]: never }, [], short);
    expect(result).toEqual({ status: 'stalled', phase, journal: [], unfinished: [] });
  });
});
