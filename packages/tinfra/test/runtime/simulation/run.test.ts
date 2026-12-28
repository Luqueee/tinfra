import { describe, expect, it } from 'vitest';
import { run } from '../../../src/runtime/simulation';
import type { Actor } from '../../../src/runtime/simulation';
import {
  jittered,
  limits,
  microtasks,
  op,
  pick,
  scenarioOf,
  show,
  turn,
} from './fixtures/scenarios';

const one: Actor = async ({ step }) => {
  await step('x', () => 1);
};

const globals = () => [Promise, fetch, Date, setTimeout, setImmediate];

const thrice: Actor = async ({ step }) => {
  for (let index = 0; index < 3; index++) await step('__proto__', () => index);
};

const twice: Actor = async ({ step }) => {
  await step('read', () => 1);
  await step('write', () => 1);
};

describe('declared operations', () => {
  it('changes no global while a run is in progress', async () => {
    const before = globals();
    let during: readonly unknown[] = [];
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', () => {
          during = globals();
        });
      },
    });
    await run(scenario, [], limits);
    expect(during).toEqual(before);
  });

  it('counts the occurrences of a name per actor, also for special names', async () => {
    const result = await run(scenarioOf({ ['__proto__']: thrice }), [], limits);
    expect(result.journal.map(({ selected }) => selected)).toEqual([
      op('__proto__', '__proto__', 1),
      op('__proto__', '__proto__', 2),
      op('__proto__', '__proto__', 3),
    ]);
  });

  it('keeps names with separators apart', async () => {
    const scenario = scenarioOf({
      'a:b': async ({ step }) => {
        await step('c', () => 1);
      },
      a: async ({ step }) => {
        await step('b:c', () => 1);
      },
    });
    const result = await run(scenario, pick(op('a:b', 'c'), op('a', 'b:c')), limits);
    expect(result.status).toBe('completed');
    expect(result.journal[0]?.enabled).toEqual([op('a', 'b:c'), op('a:b', 'c')]);
  });

  it('records the same journal however the actors arrive', async () => {
    const scenario = scenarioOf({ c: twice, a: twice, b: twice });
    const runs = await Promise.all(
      Array.from({ length: 50 }, () => run(jittered(scenario), [], limits)),
    );
    const journals = new Set(runs.map(({ journal }) => JSON.stringify(journal)));
    expect(journals.size).toBe(1);
  });
});

describe('running a step', () => {
  it('has no effect before the operation is selected', async () => {
    const calls: string[] = [];
    let duringAlice: readonly string[] = [];
    const scenario = scenarioOf({
      alice: async ({ step }) => {
        await step('x', async () => {
          calls.push('alice');
          await turn();
          duringAlice = [...calls];
        });
      },
      bob: async ({ step }) => {
        await step('x', () => calls.push('bob'));
      },
    });
    await run(scenario, [], limits);
    expect(duringAlice).toEqual(['alice']);
    expect(calls).toEqual(['alice', 'bob']);
  });

  it('delivers values of synchronous and asynchronous work by reference', async () => {
    const shared = { count: 0 };
    let seen: readonly unknown[] = [];
    const scenario = scenarioOf({
      a: async ({ step, checkpoint }) => {
        const live = await step('sync', () => shared);
        const later = await step('async', async () => shared);
        await checkpoint('after');
        seen = [live, later, live.count];
      },
      b: async ({ step }) => {
        await step('change', () => shared.count++);
      },
    });
    const expected = pick(op('a', 'sync'), op('a', 'async'), op('b', 'change'), op('a', 'after'));
    const result = await run(scenario, expected, limits);
    expect(seen).toEqual([shared, shared, 1]);
    expect(seen[0]).toBe(shared);
    expect(result.journal.map(({ outcome }) => outcome)).toEqual(
      Array.from({ length: 4 }, () => 'completed'),
    );
  });

  it('lets an actor continue after an operation error', async () => {
    const error = new Error('no');
    let caught: unknown;
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', () => {
          throw error;
        }).catch((thrown: unknown) => {
          caught = thrown;
        });
        await step('y', () => 1);
      },
    });
    const result = await run(scenario, [], limits);
    expect(result.status).toBe('completed');
    expect(caught).toBe(error);
    expect(result.journal.map(({ outcome }) => outcome)).toEqual(['failed', 'completed']);
  });
});

describe('deciding', () => {
  it('starts actors one by one', async () => {
    const order: string[] = [];
    const start =
      (name: string, ticks: number): Actor =>
      async ({ step }) => {
        order.push(`${name} starts`);
        await microtasks(ticks);
        order.push(`${name} requests`);
        await step('x', () => 1);
      };
    await run(scenarioOf({ b: start('b', 1), a: start('a', 3) }), [], limits);
    expect(order).toEqual(['a starts', 'a requests', 'b starts', 'b requests']);
  });

  it('waits for an actor busy outside its operations', async () => {
    const order: string[] = [];
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('first', () => 1);
        await new Promise((resolve) => setTimeout(resolve, 10));
        order.push('a woke');
        await step('second', () => 1);
      },
      b: async ({ step }) => {
        await step('x', () => order.push('b ran'));
      },
    });
    await run(scenario, pick(op('a', 'first'), op('b', 'x')), limits);
    expect(order).toEqual(['a woke', 'b ran']);
  });

  it('counts an actor without operations as finished', async () => {
    const result = await run(scenarioOf({ a: () => {}, b: one }), [], limits);
    expect(result.status).toBe('completed');
    expect(show(result.journal)).toEqual(['b.x:1']);
    expect(result.unfinished).toEqual([]);
  });

  it('follows the expected order', async () => {
    const result = await run(
      scenarioOf({ alice: one, bob: one }),
      pick(op('bob', 'x'), op('alice', 'x')),
      limits,
    );
    expect(show(result.journal)).toEqual(['bob.x:1', 'alice.x:1']);
  });

  it('selects the first actor by default', async () => {
    const result = await run(scenarioOf({ bob: one, alice: one }), [], limits);
    expect(show(result.journal)).toEqual(['alice.x:1', 'bob.x:1']);
  });
});
