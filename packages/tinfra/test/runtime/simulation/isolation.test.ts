import { describe, expect, it } from 'vitest';
import { explore, run } from '../../../src/runtime/simulation';
import type { Actor } from '../../../src/runtime/simulation';
import {
  limits,
  never,
  racingOrder,
  scenarioOf,
  short,
  subscription,
  turn,
  withdrawals,
} from './fixtures/scenarios';

const timers = [
  'setTimeout',
  'clearTimeout',
  'setImmediate',
  'clearImmediate',
  'setInterval',
] as const;

/** Runs `use` with every global timer replaced, restoring them however it ends. */
async function faked<T>(fake: () => void, use: () => Promise<T>): Promise<T> {
  const originals = timers.map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  try {
    for (const name of timers)
      Object.defineProperty(globalThis, name, { value: fake, configurable: true, writable: true });
    return await use();
  } finally {
    for (const [name, original] of originals)
      if (original) Object.defineProperty(globalThis, name, original);
  }
}

const hung: Actor = async ({ step, checkpoint }) => {
  await checkpoint('before');
  await step('x', never);
};

const long: Actor = async ({ step }) => {
  for (let i = 0; i < 3000; i++) await step('x', () => i);
};

describe('faked timers', () => {
  it.each([
    [
      'throw',
      () => {
        throw new Error('faked');
      },
    ],
    ['do nothing', () => {}],
  ])('still stalls when the global timers %s', async (_, fake) => {
    const result = await faked(fake, () => run(scenarioOf({ a: hung }), [], short));
    expect(result).toMatchObject({ status: 'stalled', phase: 'operation' });
    expect(result.journal).toHaveLength(2);
  });

  it('finishes a run longer than the operations a fiber runs before it yields', async () => {
    const result = await faked(
      () => {},
      () => run(scenarioOf({ a: long }), [], { ...limits, maxSteps: 3000 }),
    );
    expect(result.status).toBe('completed');
  });
});

/** A signal that counts its listeners. */
function counted() {
  const controller = new AbortController();
  const { signal } = controller;
  const listeners = new Set<unknown>();
  const add = signal.addEventListener.bind(signal);
  const remove = signal.removeEventListener.bind(signal);
  signal.addEventListener = (...args: Parameters<typeof add>) => {
    listeners.add(args[1]);
    add(...args);
  };
  signal.removeEventListener = (...args: Parameters<typeof remove>) => {
    listeners.delete(args[1]);
    remove(...args);
  };
  return { controller, signal, listeners };
}

const both: Actor = ({ step }) => Promise.all([step('p', () => 1), step('q', () => 1)]);
const failing: Actor = async ({ step }) => {
  await step('x', () => {
    throw new Error('unhandled?');
  });
};
const late: Actor = ({ step }) => {
  void turn()
    .then(turn)
    .then(() => step('late', () => 1));
};

/** One run of each way of ending. */
function endings(signal: AbortSignal) {
  const all = [
    run(subscription(false), racingOrder, { ...limits, signal }),
    run(subscription(true), racingOrder, { ...limits, signal }),
    run(scenarioOf({ a: both, b: hung }), [], { ...limits, signal }),
    run(scenarioOf({ a: failing, b: hung }), [], { ...limits, signal }),
    run(scenarioOf({ a: hung, b: hung }), [], { ...short, signal }),
    run(scenarioOf({ a: late, b: failing }), [], { ...limits, signal }),
  ];
  return Promise.all(all);
}

describe('leftovers', () => {
  it.each([
    ['runs', endings],
    [
      'explorations',
      (signal: AbortSignal) =>
        Promise.all([
          explore(subscription(true), { ...limits, maxRuns: 100, signal }),
          explore(withdrawals(), { ...limits, maxRuns: 100, signal }),
          explore(scenarioOf({ a: failing, b: hung }), { ...limits, maxRuns: 100, signal }),
        ]),
    ],
  ])('keeps no listener and reports no unhandled rejection after %s', async (_, use) => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    const { signal, listeners } = counted();
    process.on('unhandledRejection', record);
    try {
      await use(signal);
      await turn();
      await turn();
    } finally {
      process.off('unhandledRejection', record);
    }
    expect(listeners.size).toBe(0);
    expect(unhandled).toEqual([]);
  });

  it('removes the listener also after cancellation', async () => {
    const { controller, signal, listeners } = counted();
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('x', () => controller.abort());
      },
    });
    await run(scenario, [], { ...limits, signal });
    expect(listeners.size).toBe(0);
  });

  it('puts no value or error in the journal', async () => {
    const scenario = scenarioOf({
      a: async ({ step }) => {
        await step('read', () => ({ token: 'secret-value' }));
        await step('fail', () => {
          throw new Error('secret-error');
        }).catch(() => {});
      },
    });
    const { journal } = await run(scenario, [], limits);
    expect(journal).toHaveLength(2);
    expect(JSON.stringify(journal)).not.toContain('secret');
  });
});

describe('simultaneous explorations', () => {
  it.each([false, true])(
    'give the result of one alone, version checked: %s',
    async (versionChecked) => {
      const bounded = { ...limits, maxRuns: 100 };
      const alone = await explore(subscription(versionChecked), bounded);
      const together = await Promise.all(
        Array.from({ length: 20 }, () => explore(subscription(versionChecked), bounded)),
      );
      for (const exploration of together) expect(exploration).toEqual(alone);
    },
  );
});
