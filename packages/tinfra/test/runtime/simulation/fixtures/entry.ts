import { explore, run } from '../../../../src/runtime/simulation';
import type { Actor, Expected, Scenario } from '../../../../src/runtime/simulation';
import {
  bothReadFirst,
  limits,
  never,
  op,
  pick,
  racingOrder,
  scenarioOf,
  short,
  subscription,
  summary,
  withdrawals,
} from './scenarios';

const one: Actor = async ({ step }) => {
  await step('x', () => 1);
};

function cancelled() {
  const controller = new AbortController();
  const scenario = scenarioOf({
    a: async ({ step }) => {
      await step('x', () => controller.abort());
    },
    b: one,
  });
  return run(scenario, [], { ...limits, signal: controller.signal });
}

async function report<State>(scenario: Scenario<State>, expected: readonly Expected[] = []) {
  return summary(await run(scenario, expected, limits));
}

async function explored<State>(scenario: Scenario<State>, maxRuns = 100) {
  const exploration = await explore(scenario, { ...limits, maxRuns });
  return exploration.status === 'failed'
    ? { ...exploration, failure: summary(exploration.failure) }
    : exploration;
}

const results = {
  buggy: await report(subscription(false), racingOrder),
  fixed: await report(subscription(true), racingOrder),
  withdrawals: await report(withdrawals(), bothReadFirst),
  exploredBuggy: await explored(subscription(false)),
  exploredFixed: await explored(subscription(true)),
  exploredWithdrawals: await explored(withdrawals()),
  limited: await explored(subscription(true), 2),
  names: await report(scenarioOf({ b: one, B: one, 'a:b': one, a: one, ä: one, __x: one })),
  misuse: await report(
    scenarioOf({
      a: async ({ step }) => {
        await Promise.all([step('p', () => 1), step('q', () => 1)]);
      },
    }),
  ),
  diverged: await report(scenarioOf({ a: one }), pick(op('zoe', 'x'))),
  cancelled: summary(await cancelled()),
  stalled: summary(
    await run(
      scenarioOf({
        a: async ({ step }) => {
          await step('x', never);
        },
      }),
      [],
      short,
    ),
  ),
};

process.stdout.write(JSON.stringify(results));
