import { describe, expect, it } from 'vitest';
import { run } from '../../../src/runtime/simulation';
import type { Actor, ActorContext } from '../../../src/runtime/simulation';
import { limits, microtasks, scenarioOf } from './fixtures/scenarios';

const other: Actor = async ({ step }) => {
  await step('z', () => 1);
};

const misuses: readonly (readonly [string, string, (context: ActorContext) => unknown])[] = [
  ['two steps at once', 'q', ({ step }) => Promise.all([step('p', () => 1), step('q', () => 1)])],
  [
    'a second step some microtasks later',
    'q',
    ({ step }) => Promise.all([step('p', () => 1), microtasks(20).then(() => step('q', () => 1))]),
  ],
  ['a nested step', 'q', ({ step }) => step('p', () => step('q', () => 1))],
  [
    'a step nobody awaits',
    'p',
    ({ step }) => {
      void step('p', () => 1);
    },
  ],
  [
    'a step after the actor finished',
    'p',
    ({ step }) => {
      void microtasks(20).then(() => step('p', () => 1));
    },
  ],
  [
    'a caught error',
    'q',
    async ({ step }) => {
      const first = step('p', () => 1);
      await step('q', () => 1).catch(() => {});
      await first;
    },
  ],
];

describe('invalid use of a step', () => {
  it.each(misuses)('ends the run on %s', async (_, operation, actor) => {
    const result = await run(scenarioOf({ a: actor, b: other }), [], limits);
    expect(result).toMatchObject({ status: 'invalid_step', actor: 'a', operation });
    expect(result.unfinished).toEqual([]);
  });

  it.each(misuses)('ends the run on %s by a sole actor', async (_, operation, actor) => {
    const result = await run(scenarioOf({ a: actor }), [], limits);
    expect(result).toMatchObject({ status: 'invalid_step', actor: 'a', operation });
  });

  it('never settles a step requested after the actor finished', async () => {
    const settled: string[] = [];
    const late = scenarioOf({
      a: ({ step }) => {
        void microtasks(5)
          .then(() => step('p', () => 1))
          .finally(() => settled.push('p'));
      },
    });
    await run(late, [], limits);
    expect(settled).toEqual([]);
  });

  it('reports the error of an actor that throws with a step requested', async () => {
    const error = new Error('gave up');
    const scenario = scenarioOf({
      a: async ({ step }) => {
        void step('p', () => 1);
        throw error;
      },
    });
    const result = await run(scenario, [], limits);
    expect(result).toMatchObject({ status: 'actor_failed', actor: 'a', error, unfinished: [] });
  });
});
