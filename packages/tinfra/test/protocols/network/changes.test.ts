import { connect } from 'node:net';
import { expect, it } from 'vitest';
import { CheckError, resilience } from '../../../src/protocols/checks';
import type { CheckReport } from '../../../src/protocols/checks';
import { smallChanges } from '../../../src/protocols/checks/engine/resilience/changes';
import type { Change } from '../../../src/protocols/checks/engine/resilience/changes';
import { HttpStatusError } from '../../../src/protocols/clients/http';
import { fake } from '../checks/fakes';
import { openShop } from './shop';

const refuse = () => new Response(null, { status: 422 });
const noFault = fake({ on: () => ({ effect: 'applied' }) }).fault;

function take(count: number, changes: Generator<Change>): Change[] {
  const taken: Change[] = [];
  for (const change of changes) {
    if (taken.length === count) break;
    taken.push(change);
  }
  return taken;
}

const order = {
  total: 42.5,
  note: 'hi 🎉',
  gift: false,
  items: [{ units: 3 }],
  at: new Date(0),
  coupon: null,
  weight: Number.NaN,
};

it('changes one value of plain data at a time, and keeps its type', () => {
  const changes = take(300, smallChanges(order, 1));
  expect(changes.slice(0, 5).map(({ field, from, to }) => [field, from, to])).toEqual([
    ['total', 42.5, 0],
    ['note', 'hi 🎉', ''],
    ['gift', false, true],
    ['items', [{ units: 3 }], []],
    ['items.0.units', 3, 0],
  ]);
  expect(changes[4]?.data).toEqual({ ...order, items: [{ units: 0 }] });
  for (const { field, from, to, data } of changes) {
    expect(typeof to).toBe(typeof from);
    expect(data).toMatchObject({ at: order.at, coupon: null, weight: Number.NaN });
    if (field === 'total') expect(to).toBe(Number(Number(to).toFixed(1)));
    if (field === 'items.0.units') expect(Number.isInteger(to)).toBe(true);
    // A text cut in half of an emoji would change on its way to the application.
    if (typeof to === 'string') expect(Buffer.from(to).toString()).toBe(to);
  }
  expect(order.items).toEqual([{ units: 3 }]);
});

it('repeats the changes of a seed, whatever fields are left out, and none twice', () => {
  const changes = take(300, smallChanges(order, 7));
  expect(take(300, smallChanges(order, 7))).toEqual(changes);
  expect(take(300, smallChanges(order, 8))).not.toEqual(changes);
  const notes = changes.filter(({ field }) => field === 'note');
  expect(new Set(notes.map(({ to }) => to)).size).toBe(notes.length);
  const without = take(200, smallChanges(order, 7, new Set(['total', 'gift'])));
  expect(without.filter(({ field }) => field === 'note').slice(0, notes.length)).toEqual(notes);
  expect(without.some(({ field }) => field === 'total')).toBe(false);
});

it.each([[undefined], [null], [new Date(0)], [[]], [{ size: 1n }]])(
  'has nothing to change in %s',
  (example) => {
    expect([...smallChanges(example, 1)]).toEqual([]);
  },
);

const report = (check: Promise<CheckReport>) =>
  check.catch((error: unknown) => {
    if (CheckError.is(error)) return error.report;
    throw error;
  });

const changes = ({ scenarios }: Pick<CheckReport, 'scenarios'>) =>
  scenarios.filter(({ name }) => name.includes(': change ') && !name.includes(': fault '));

it('finds data that nobody thought of, leaves that field, and the seed repeats it', async () => {
  await using shop = await openShop();
  const scenario = {
    ...shop.scenario,
    input: { total: 4200, note: 'hi' },
    vary: { count: 6, seed: 1 },
    // Defect: a free order says that it was charged.
    run: ({ id, data }: { id: string; data: { total: number } }) =>
      data.total === 0 ? new Response(null, { status: 201 }) : shop.buy(id, data.total),
    read: ({ id, data }: { id: string; data: { total: number } }) =>
      shop.scenario.read({ id, data: data.total }),
  };
  const found = await report(resilience(scenario));
  expect(found).toMatchObject({ verdict: 'failed', seed: 1 });
  expect(changes(found).filter(({ result }) => result === 'failed')).toEqual([
    { name: 'input: change 1 (total: 0)', result: 'failed' },
  ]);
  expect(changes(found).filter(({ name }) => name.includes('total:'))).toHaveLength(1);
  expect((await report(resilience(scenario))).scenarios).toEqual(found.scenarios);
});

it('tells refused data from broken behavior, and runs the case again', async () => {
  await using shop = await openShop();
  const found = await resilience({
    ...shop.scenario,
    vary: { count: 3, seed: 1 },
    run: ({ id, data }: { id: string; data: number }) => (data < 0 ? refuse() : shop.buy(id, data)),
  });
  expect(changes(found).map(({ result }) => result)).toEqual(['passed', 'passed', 'refused']);
  expect(found.scenarios.at(-1)).toEqual({ name: 'input: original again', result: 'passed' });
});

it.each([
  ['answers 500', () => new Response(null, { status: 500 })],
  [
    'throws the 500 of a typed client',
    () => {
      throw new HttpStatusError(new Response(null, { status: 500 }));
    },
  ],
  [
    'hangs up',
    () => {
      throw new TypeError('fetch failed');
    },
  ],
])('fails a change when the application %s, even if `verify` holds', async (_, crash) => {
  await using shop = await openShop();
  const found = await report(
    resilience({
      ...shop.scenario,
      vary: { count: 1, seed: 1 },
      run: ({ id, data }) => (data === 0 ? crash() : shop.buy(id, data)),
      verify: () => true,
    }),
  );
  expect(changes(found)).toEqual([{ name: 'input: change 1 (input: 0)', result: 'failed' }]);
});

it('breaks the calls that only a change makes, once', async () => {
  await using shop = await openShop();
  const found = await report(
    resilience({
      faults: shop.faults,
      input: { gift: false, note: 'hi' },
      vary: { count: 4, seed: 1 },
      run: async ({ id, data }) => {
        if (!data.gift) return shop.buy(id, 1);
        const body = `${id} gift`;
        // Defect: nobody looks at the answer.
        await fetch(`${shop.net.url.bank}/gifts`, { method: 'POST', body }).catch(() => {});
        return new Response();
      },
      read: ({ id, data }) => shop.bank.of(id).length === 1 || !data.gift,
      verify: ({ state }) => state,
    }),
  );
  const faulted = found.scenarios.filter(({ name }) => /change .*: fault /.test(name));
  expect(faulted.map(({ result }) => result)).toEqual(['failed', 'passed', 'failed']);
});

it('applies a chosen fault to an accepted change too', async () => {
  const found = await report(
    resilience({
      faults: noFault,
      input: 1,
      vary: { count: 1, seed: 1 },
      run: () => 1,
      read: ({ data }) => data,
      // Defect: the changed input alone breaks, and only under the fault.
      verify: ({ state, fault }) => !fault || state === 1,
    }),
  );
  expect(changes(found)).toEqual([
    { name: 'input: change 1 (input: 0)', result: 'passed' },
    { name: 'input: change 1 (input: 0): faulted', result: 'failed' },
  ]);
});

it('does not doubt a change only because it makes no call to break', async () => {
  await using shop = await openShop();
  const found = await resilience({
    ...shop.scenario,
    faults: shop.faults.loseReply({}).once(),
    vary: { count: 1, seed: 1 },
    run: ({ id, data }) => (data === 0 ? new Response() : shop.buy(id, data)),
    verify: () => true,
  });
  expect(changes(found)).toEqual([{ name: 'input: change 1 (input: 0)', result: 'passed' }]);
});

it('reports what the network could not carry for a changed input only', async () => {
  await using shop = await openShop();
  const upgrade = async () => {
    const socket = connect(Number(new URL(shop.net.url.bank).port), '127.0.0.1');
    socket.end('GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    socket.resume();
    await new Promise((resolve) => socket.once('close', resolve));
  };
  const found = await report(
    resilience({
      ...shop.scenario,
      faults: shop.faults.loseReply({}).once(),
      vary: { count: 1, seed: 1 },
      run: async ({ id, data }) => {
        if (data === 0) await upgrade();
        return shop.buy(id, data);
      },
      verify: () => true,
    }),
  );
  expect(found.verdict).toBe('incomplete');
  expect(changes(found)).toEqual([
    { name: 'input: change 1 (input: 0)', result: 'unproven' },
    { name: 'input: change 1 (input: 0): faulted', result: 'unproven' },
  ]);
});

/** The changed input 0 fails only under the fault; `gift` can be changed again and again. */
const failsFaulted = (budget?: { readonly maxScenarios: number }) =>
  report(
    resilience({
      faults: noFault,
      input: { total: 1 },
      vary: { count: 6, seed: 1 },
      run: ({ data }) => (data.total < 0 ? refuse() : new Response()),
      read: ({ data }) => data.total,
      verify: ({ state, fault }) => !fault || state !== 0,
      ...(budget && { budget }),
    }),
  );

it('leaves a field whose change fails only under the fault', async () => {
  const names = changes(await failsFaulted()).map(({ name }) => name);
  expect(names).toEqual(['input: change 1 (total: 0)', 'input: change 1 (total: 0): faulted']);
});

it('keeps the last scenario for the rerun after queued follow-ups', async () => {
  let calls = 0;
  // Refuses the first change; every later one is accepted and has a follow-up.
  const found = await report(
    resilience({
      faults: noFault,
      input: 'abc',
      vary: { count: 3, seed: 1 },
      run: () => (++calls === 3 ? refuse() : new Response()),
      verify: () => true,
      budget: { maxScenarios: 5 },
    }),
  );
  expect(found.scenarios.map(({ result }) => result)).toEqual([
    'passed',
    'passed',
    'refused',
    'passed',
    'not_started',
    'passed',
  ]);
  expect(found.scenarios.at(-1)?.name).toBe('input: original again');
  expect(found.verdict).toBe('incomplete');
});

it('is incomplete when the changes used something up', async () => {
  await using shop = await openShop();
  let stock = 9;
  const found = await report(
    resilience({
      ...shop.scenario,
      faults: shop.faults.loseReply({}).once(),
      input: 2,
      vary: { count: 6, seed: 1 },
      run: ({ id, data }: { id: string; data: number }) => {
        if (data < 1 || stock < data) return refuse();
        stock -= data;
        return shop.buy(id, data);
      },
    }),
  );
  expect(found.verdict).toBe('incomplete');
  expect(found.scenarios.at(-1)).toEqual({ name: 'input: original again', result: 'unproven' });
});

it.each([
  ['there is nothing to vary', { vary: { count: 3, seed: 1 }, input: null }],
  ['maxScenarios 3', { vary: { count: 3, seed: 1 }, budget: { maxScenarios: 3 } }],
])('is incomplete: %s', async (reason, settings) => {
  const scenario = { run: () => 1, verify: () => true, faults: noFault };
  await expect(resilience({ ...scenario, input: 1, ...settings })).rejects.toThrow(reason);
});

it('refuses a count or a seed that repeats nothing', async () => {
  const scenario = { run: () => 1, verify: () => true, faults: noFault };
  await expect(resilience({ ...scenario, vary: { count: 1.5, seed: 1 } })).rejects.toThrow('vary');
});
