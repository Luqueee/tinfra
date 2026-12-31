import { expect, it } from 'vitest';
import { HttpStatusError } from '../../../src/protocols/clients/http';
import { open } from '../../../src/runtime/environment';
import { network } from '../../../src/protocols/network';
import { smallChanges } from '../../../src/protocols/network/changes';
import type { Change } from '../../../src/protocols/network/changes';
import { fragile, openShop, patience } from './shop';

const refuse = () => new Response(null, { status: 422 });
const accept = (total: number) => {
  if (total < 0) throw new Error('negative');
  return total;
};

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

it('finds data that nobody thought of, leaves that field, and the seed repeats it', async () => {
  await using shop = await openShop();
  const scenario = {
    ...shop.scenario,
    example: { total: 4200, note: 'hi' },
    changes: 8,
    // Defect: a free order says that it was charged.
    run: (id: string, { total }: { total: number }) =>
      total === 0 ? new Response() : shop.buy(id, total),
    check: (id: string, { total }: { total: number }) => shop.scenario.check(id, total),
  };
  const report = await fragile(shop.net.survives(scenario));
  expect(report.broken).toEqual([
    {
      variant: 'total: 0',
      change: { field: 'total', from: 4200, to: 0 },
      result: 'broken',
      wrong: 'charged []',
      clients: ['200'],
    },
  ]);
  const changed = report.tries.flatMap(({ change }) => (change ? [change] : []));
  expect(changed.map(({ field }) => field)).toEqual(['total', ...Array<string>(7).fill('note')]);
  expect(String(report)).toMatch(/^Breaks in 1 of 12 tries/);
  expect(String(report)).toContain(`8 small changes   ✓ 7   ✗ 1   refused 0   seed ${report.seed}`);
  expect(String(report)).toContain(
    '✗ total: 0 instead of 4200\n    The client saw 200\n    charged []',
  );
  const again = await fragile(shop.net.survives({ ...scenario, seed: report.seed ?? -1 }));
  expect(again.tries.map(({ variant }) => variant)).toEqual(
    report.tries.map(({ variant }) => variant),
  );
});

it.each(['run', 'given'] as const)('does not count data refused by `%s` as broken', async (by) => {
  await using shop = await openShop();
  const report = await shop.net.survives({
    ...shop.scenario,
    changes: 3,
    given: (_, total: number) => (by === 'given' ? accept(total) : total),
    run: (id, total) => shop.buy(id, accept(total)),
  });
  const changes = report.tries.filter(({ change }) => change);
  expect(changes.map(({ variant, result }) => [variant, result])).toEqual([
    ['example: 0', 'passed'],
    ['example: 4201', 'passed'],
    ['example: -1', 'refused'],
  ]);
  expect(String(report)).toMatch(/^Survives all 6 tries/);
  expect(String(report)).toContain('refused 1');
  expect(String(report)).toContain('  refused: example: -1');
  expect(String(report)).not.toContain('ran out');
});

it.each([
  ['answers 500', '500', () => new Response(null, { status: 500 })],
  [
    'hangs up',
    'fetch failed',
    () => {
      throw new TypeError('fetch failed');
    },
  ],
  [
    'makes a typed client throw',
    '500',
    () => {
      throw new HttpStatusError(new Response(null, { status: 500 }));
    },
  ],
])('is broken when the application %s, even if `check` holds', async (_, said, crash) => {
  await using shop = await openShop();
  const report = await fragile(
    shop.net.survives({
      ...shop.scenario,
      changes: 1,
      run: (id, total) => (total === 0 ? crash() : shop.buy(id, total)),
      check: () => {},
    }),
  );
  expect(report.broken.map(({ variant, clients }) => [variant, clients])).toEqual([
    ['example: 0', [said]],
  ]);
  expect(String(report)).toContain('accept or refuse this data, not crash');
});

it('breaks the calls that only a change makes, once', async () => {
  await using shop = await openShop();
  const report = await fragile(
    shop.net.survives({
      ...shop.scenario,
      example: { gift: false, note: 'hi' },
      changes: 4,
      run: async (id, { gift }) => {
        if (!gift) return shop.buy(id, 1);
        // Defect: nobody looks at the answer.
        await fetch(`${shop.net.url.bank}/gifts`, { method: 'POST', body: id }).catch(() => {});
        return new Response();
      },
      check: (id, { gift }) => shop.bank.of(id).length === 1 || !gift,
    }),
  );
  const gifts = report.tries.filter(({ call }) => call?.operation === 'POST /gifts');
  expect(gifts.map(({ variant, fault, result }) => [variant, fault, result])).toEqual([
    ['gift: true', 'unreachable', 'broken'],
    ['gift: true', 'reply lost', 'passed'],
    ['gift: true', 'error 503', 'broken'],
  ]);
  expect(report.broken).toHaveLength(2);
  expect(String(report)).toMatch(/\ngift: true\n {2}POST \/gifts → bank +✗ +✓ +✗\n/);
  expect(String(report)).toContain('✗ gift: true: POST /gifts never reached bank');
});

it('says when the attempts used something up', async () => {
  await using shop = await openShop();
  // One attempt unbroken, two clients at once, and three faults with their retry.
  let stock = 9;
  const report = await shop.net.survives({
    ...shop.scenario,
    example: 1,
    changes: 5,
    run: (id, units) => {
      if (units < 1 || stock < units) return refuse();
      stock -= units;
      return shop.buy(id, units);
    },
  });
  expect(report.broken).toEqual([]);
  expect(String(report)).toContain('ended up refusing even the example');
});

it('tries 100 changes to an example, and none without it', async () => {
  await using net = await open(network());
  const scenario = { run: () => {}, check: () => {}, patience: 10 };
  const report = await net.survives({ ...scenario, example: 1 });
  expect(report.tries.filter(({ change }) => change)).toHaveLength(100);
  for (const none of [{ variants: { one: 1 } }, { example: 1, changes: 0 }]) {
    const { seed, tries } = await net.survives({ ...scenario, ...none, patience });
    expect([seed, tries.length]).toEqual([undefined, 1]);
  }
}, 30_000);
