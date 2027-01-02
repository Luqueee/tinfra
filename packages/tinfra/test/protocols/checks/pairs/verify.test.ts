import { setTimeout as pause } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { concurrency, idempotency, resilience } from '../../../../src/protocols/checks';
import { answer, fake } from '../fakes';
import { rejection } from './team';

/** Turns of a queue. `stuck` gives 2 to everyone, `early` reads the counter before it waits. */
function queue(kind: 'atomic' | 'stuck' | 'early' | 'lost') {
  const counters = new Map<string, number>();
  const calls = { count: 0 };
  const take = async (id: string) => {
    calls.count += 1;
    const seen = counters.get(id) ?? 0;
    if (kind !== 'atomic' && kind !== 'stuck') await pause(25);
    const count = kind === 'lost' ? seen + 1 : (counters.get(id) ?? 0) + 1;
    counters.set(id, count);
    if (kind === 'stuck') return 2;
    return kind === 'early' ? seen + 1 : count;
  };
  return { calls, take, count: (id: string) => counters.get(id) };
}

const turns = (app: ReturnType<typeof queue>) =>
  concurrency({
    given: ({ id }) => id,
    run: { ana: ({ data }) => app.take(data), leo: ({ data }) => app.take(data) },
    read: ({ data }) => app.count(data),
    verify: ({ results }) => results.ana !== results.leo,
    attempts: 3,
  });

const stages = async (check: Promise<unknown>) => {
  const error = await rejection(check);
  const violations = error.report.verdict === 'failed' ? error.report.violations : [];
  return { error, stages: violations.map(({ stage }) => stage) };
};

describe('`verify` of check.concurrency', () => {
  it('fails an order that is already broken, and tries no pair', async () => {
    const app = queue('stuck');
    const { error, stages: found } = await stages(turns(app));
    expect(found).toEqual(['verify']);
    expect(error.message).toContain(
      'The invariant fails without sending both at once, in `ana` then `leo`: `verify` returned false',
    );
    expect(app.calls.count).toBe(2);
    await expect(turns(queue('atomic'))).resolves.toMatchObject({ verdict: 'passed' });
  });

  it('fails a pair that gives one turn twice, although the counter is as in both orders', async () => {
    const { stages: found } = await stages(turns(queue('early')));
    expect(found).toEqual(['verify']);
  });

  it('keeps one violation of `verify` and one of `compare` for a pair that fails both', async () => {
    const { error, stages: found } = await stages(turns(queue('lost')));
    expect(found).toEqual(['verify', 'compare']);
    expect(error.message).toContain('neither order leaves (attempt 1 of 3)');
  });

  it('does not hide the comparison when it holds', async () => {
    const app = queue('lost');
    const check = concurrency({
      given: ({ id }) => id,
      run: { ana: ({ data }) => app.take(data), leo: ({ data }) => app.take(data) },
      read: ({ data }) => app.count(data),
      verify: () => true,
      attempts: 3,
    });
    expect((await stages(check)).stages).toEqual(['compare']);
  });

  it('keeps the place of an assertion that fails after a wait', async () => {
    const check = concurrency({
      run: { a: () => 1, b: () => 2 },
      read: () => 1,
      verify: async ({ state }) => {
        await pause(1);
        expect(state, 'nothing is stored').toBe(2);
      },
    });
    const { error } = await stages(check);
    expect(error.message).toContain('nothing is stored');
    expect(error.stack?.split(error.message)[1]).toMatch(/^\n +at .*verify\.test\.ts/);
  });
});

/** One order per id: the first to arrive is told 201. `careless` lets the other write too. */
function orders(guard: 'guarded' | 'careless') {
  const stored = new Map<string, { claimed?: true; done?: true; amount?: number }>();
  const place = async (id: string, amount: number) => {
    const order = stored.get(id) ?? {};
    stored.set(id, order);
    if (order.done || (guard === 'guarded' && order.claimed)) return answer(409);
    const first = !order.claimed;
    order.claimed = true;
    // The one that arrived second writes last.
    await pause(first ? 20 : 60);
    order.amount = amount;
    order.done = true;
    return answer(first ? 201 : 409);
  };
  return { place, amount: (id: string) => stored.get(id)?.amount };
}

const placed = (app: ReturnType<typeof orders>) =>
  concurrency({
    given: ({ id }) => id,
    run: {
      small: ({ data }) => app.place(data, 100),
      large: ({ data }) => app.place(data, 999),
    },
    read: ({ data }) => app.amount(data),
    verify: ({ results, state }) => state === (results.small.status === 201 ? 100 : 999),
    attempts: 4,
  });

it('asks that the amount stored is the one of the operation that got 201', async () => {
  expect((await stages(placed(orders('careless')))).stages).toContain('verify');
  await expect(placed(orders('guarded'))).resolves.toMatchObject({ verdict: 'passed' });
});

/** `verify` is on the prototype, as a method of a class is. It refuses every run. */
class Refusing {
  verify() {
    return false;
  }
}

class Once extends Refusing {
  readonly run = () => answer(201);
}

class Faulted extends Once {
  readonly faults = fake({ on: () => ({ effect: 'failed' }) }).fault;
}

class Pair extends Refusing {
  readonly run = { ana: () => answer(201), leo: () => answer(201) };
  readonly read = () => 0;
  readonly attempts = 1;
}

describe('a scenario that is a class instance', () => {
  it.each([
    ['idempotency', () => idempotency(new Once())],
    ['resilience', () => resilience(new Faulted())],
    ['concurrency', () => concurrency(new Pair())],
  ] as const)('keeps its `verify` in check.%s', async (_, checked) => {
    const { error, stages: found } = await stages(checked());
    expect(found).toContain('verify');
    expect(error.message).toContain('`verify` returned false');
  });
});
