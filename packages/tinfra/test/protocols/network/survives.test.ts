import { EventEmitter, once } from 'node:events';
import { expect, it } from 'vitest';
import { http } from 'tinfra/protocols';
import { open } from '../../../src/runtime/environment';
import { Fragile, network } from '../../../src/protocols/network';
import { fragile, openShop, patience, summary } from './shop';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it('passes when the application recovers from everything', async () => {
  await using shop = await openShop();
  const report = await shop.net.survives(shop.scenario);
  expect(report.broken).toEqual([]);
  expect(report.tries.map(({ fault, clients }) => [fault, clients])).toEqual([
    ['twice at once', ['201', '201']],
    ['unreachable', ['502', '201']],
    ['reply lost', ['502', '201']],
    ['error 503', ['502', '201']],
  ]);
  expect(String(report)).toMatch(/^Survives all 4 tries/);
});

it('finds a purchase that is charged again', async () => {
  await using shop = await openShop({ forgetsKey: true });
  const report = await fragile(shop.net.survives(shop.scenario));
  expect(summary(report)).toEqual(['twice at once', 'POST /charges reply lost']);
  const text = String(report);
  expect(text).toMatch(/^Breaks in 2 of 4 tries/);
  expect(text).toContain('✗ example: two clients at once\n    The clients saw 201 and 201\n');
  expect(text).toContain(
    '✗ example: bank did POST /charges, but its reply was lost\n' +
      '    The client saw 502, tried again and got 201\n' +
      '    charged [4200,4200]',
  );
  expect(text).not.toContain('secret-in');
});

it('finds an application that hides errors, and tells the same consequence once', async () => {
  await using shop = await openShop({ hidesErrors: true });
  const report = await fragile(shop.net.survives(shop.scenario));
  expect(summary(report)).toEqual(['POST /charges unreachable', 'POST /charges error 503']);
  expect(String(report)).toContain(
    '✗ example: POST /charges never reached bank\n' +
      '✗ example: bank answered 503 to POST /charges\n' +
      '    The client saw 201\n' +
      '    charged []',
  );
});

it('points at the line of the test that called it', async () => {
  await using shop = await openShop({ forgetsKey: true });
  const error: unknown = await shop.net.survives(shop.scenario).catch((cause: unknown) => cause);
  if (!(error instanceof Fragile)) throw new Error('Nothing broke');
  const [message, trace] = error.stack?.split(error.message) ?? [];
  expect(message).toBe('Fragile: ');
  expect(trace).toMatch(/^\n +at .*survives\.test\.ts/);
});

it('tells a wrong scenario from a fragile application', async () => {
  await using shop = await openShop();
  const cause = new Error('no such order');
  const failing = { code: 'scenario_failed', cause };
  const throws = () => {
    throw cause;
  };
  const { net, scenario } = shop;
  await expect(net.survives({ ...scenario, check: throws })).rejects.toMatchObject({
    ...failing,
    message: 'example fails on its own, before breaking anything: no such order',
  });
  await expect(net.survives({ ...scenario, run: throws })).rejects.toMatchObject(failing);
  await expect(net.survives({ ...scenario, given: throws })).rejects.toMatchObject(failing);
  await expect(
    net.survives({ run: () => new Response(null, { status: 422 }), check: () => {}, patience }),
  ).rejects.toThrow('scenario fails on its own, before breaking anything: the client saw 422');
  await expect(net.survives({ ...scenario, check: () => false })).rejects.toThrow(
    'check returned false',
  );
});

it.each(['result', 'exchange'] as const)('sees a refusal in `client.%s`', async (method) => {
  await using net = await open(network());
  const client = http.client({
    baseUrl: 'http://shop.test',
    contract: http.define({
      buy: { method: 'POST', path: '/orders', responses: { 422: undefined } },
    }),
    fetch: async () => new Response(null, { status: 422 }),
  });
  await expect(
    net.survives({ run: () => client.buy[method](), check: () => {}, patience }),
  ).rejects.toThrow('scenario fails on its own, before breaking anything: the client saw 422');
});

it('fails when the application does not use the network', async () => {
  await using shop = await openShop();
  const survives = shop.net.survives({ run: () => {}, check: () => {}, patience });
  await expect(survives).rejects.toMatchObject({ code: 'scenario_failed' });
  await expect(survives).rejects.toThrow('url.bank');
});

it('only repeats the client when there are no services', async () => {
  await using net = await open(network());
  const orders: string[] = [];
  const scenario = {
    run: (id: string) => orders.push(id),
    check: (id: string) => orders.filter((order) => order === id).length === 1,
    patience,
  };
  const report = await fragile(net.survives(scenario));
  expect(summary(report)).toEqual(['twice at once']);
  expect(report.tries).toHaveLength(1);
});

it('uses a new id per attempt, and the same one when the client tries again', async () => {
  await using shop = await openShop();
  const ids: string[] = [];
  await shop.net.survives({
    ...shop.scenario,
    run: (id, total) => {
      ids.push(id);
      return shop.buy(id, total);
    },
  });
  // Unbroken once, twice at once, and three faults with their retry.
  expect(ids).toHaveLength(9);
  expect(new Set(ids).size).toBe(5);
});

it('neither breaks nor lists what `given` calls, and passes on what it returns', async () => {
  await using shop = await openShop();
  const report = await shop.net.survives({
    example: 10,
    changes: 0,
    given: async (id, total) => {
      const response = await fetch(`${shop.net.url.bank}/carts`, {
        method: 'POST',
        body: JSON.stringify({ order: `cart-${id}`, total }),
      });
      return { cart: response.status, total };
    },
    run: (id, { total }) => shop.buy(id, total),
    check: (id, { cart, total }) => cart === 201 && shop.bank.of(id).join() === String(total),
    patience,
  });
  expect(new Set(report.tries.map(({ call }) => call?.operation))).toEqual(
    new Set([undefined, 'POST /charges']),
  );
});

it('breaks a call that two variants make only once', async () => {
  await using shop = await openShop();
  const { example: _, ...scenario } = shop.scenario;
  const report = await shop.net.survives({ ...scenario, variants: { card: 1, voucher: 2 } });
  expect(
    report.tries
      .filter(({ variant, call }) => variant === 'voucher' && call)
      .map(({ result, like }) => [result, like]),
  ).toEqual([
    ['skipped', 'card'],
    ['skipped', 'card'],
    ['skipped', 'card'],
  ]);
  expect(String(report)).toContain('same calls as card');
  expect(String(report)).toContain('– 3 not tried: another variant makes the same call');
});

it('says that a call which did not happen again was not tried', async () => {
  await using shop = await openShop();
  let cached = false;
  const report = await shop.net.survives({
    ...shop.scenario,
    run: async (id, total) => {
      if (!cached) await fetch(`${shop.net.url.bank}/rates`, { method: 'POST', body: '{}' });
      cached = true;
      return shop.buy(id, total);
    },
  });
  const rates = report.tries.filter(({ call }) => call?.operation === 'POST /rates');
  expect(rates.map(({ result }) => result)).toEqual(['missed', 'missed', 'missed']);
  expect(String(report)).toMatch(/^Survives all 4 tries/);
});

it('breaks each repetition of a call, and never loses the reply of a read', async () => {
  await using net = await open(network({ services: { stock: () => new Response('1') } }));
  const report = await net.survives({
    run: async (id) => {
      for (const item of [1, 2]) await fetch(`${net.url.stock}/items/${item}?of=${id}`);
    },
    check: () => {},
    patience,
  });
  expect(report.tries.flatMap(({ call, fault }) => (call ? [[call, fault]] : []))).toEqual(
    [0, 1].flatMap((turn) =>
      ['unreachable', 'error 503'].map((fault) => [
        { service: 'stock', operation: 'GET /items/:id', turn },
        fault,
      ]),
    ),
  );
});

it('waits for an application that finishes later', async () => {
  await using shop = await openShop();
  const paid = new Set<string>();
  const report = await shop.net.survives({
    ...shop.scenario,
    run: async (id, total) => {
      const response = await shop.buy(id, total);
      if (response.ok) setTimeout(() => paid.add(id), 300);
      return response;
    },
    check: (id) => paid.has(id),
    patience: 1000,
  });
  expect(report.broken).toEqual([]);
}, 30_000);

it('sees the duplicate of a worker that repeats a call whose reply was lost', async () => {
  await using shop = await openShop({ forgetsKey: true });
  const report = await fragile(
    shop.net.survives({
      ...shop.scenario,
      run: (id, total) => {
        const work = async (): Promise<void> => {
          if ((await shop.buy(id, total)).ok) return;
          await sleep(700);
          await work();
        };
        void work();
      },
      patience: 1000,
    }),
  );
  expect(summary(report)).toEqual(['twice at once', 'POST /charges reply lost']);
}, 30_000);

it('ignores a late call of an earlier attempt', async () => {
  await using shop = await openShop();
  let last: string | undefined;
  const report = await shop.net.survives({
    ...shop.scenario,
    run: async (id, total) => {
      if (last !== undefined && last !== id)
        await fetch(`${shop.net.url.bank}/late/${last}`, { method: 'POST', body: '{}' });
      last = id;
      return shop.buy(id, total);
    },
    check: () => {},
  });
  expect(report.tries.some(({ call }) => call?.operation.includes('late'))).toBe(false);
  expect(report.tries.every(({ result }) => result === 'passed')).toBe(true);
});

it('does not wait forever for an application that never stops calling', async () => {
  await using shop = await openShop();
  const poll = setInterval(() => {
    fetch(`${shop.net.url.bank}/poll`).catch(() => {});
  }, 10);
  try {
    const report = await shop.net.survives({ ...shop.scenario, check: () => {} });
    expect(report.broken).toEqual([]);
  } finally {
    clearInterval(poll);
  }
}, 30_000);

it('runs one scenario at a time, and stays usable', async () => {
  await using shop = await openShop();
  const first = shop.net.survives(shop.scenario);
  let ran = false;
  const second = shop.net.survives({
    run: () => {
      ran = true;
    },
    check: () => {},
  });
  await expect(second).rejects.toMatchObject({ code: 'network_busy' });
  expect(ran).toBe(false);
  expect((await first).broken).toEqual([]);
  expect((await shop.net.survives(shop.scenario)).broken).toEqual([]);
});

it('stops when the signal of the test aborts, and releases held calls', async () => {
  await using shop = await openShop();
  const controller = new AbortController();
  const reason = new Error('timed out');
  const calls: Promise<Response>[] = [];
  let runs = 0;
  const survives = shop.net.survives({
    ...shop.scenario,
    run: (id, total) => {
      runs += 1;
      // The second client of `twice at once` makes no call, so the call of the first one is held.
      if (runs === 3) return new Promise(() => controller.abort(reason));
      const call = shop.buy(id, total);
      calls.push(call);
      return call;
    },
    signal: controller.signal,
  });
  await expect(survives).rejects.toBe(reason);
  expect((await Promise.all(calls)).map(({ status }) => status)).toEqual([201, 201]);
  await sleep(100);
  expect(runs).toBe(3);
  await expect(shop.net.survives({ ...shop.scenario, signal: controller.signal })).rejects.toBe(
    reason,
  );
  expect(runs).toBe(3);
  expect((await shop.net.survives(shop.scenario)).broken).toEqual([]);
});

it('stops when the network closes', async () => {
  await using shop = await openShop();
  let runs = 0;
  const events = new EventEmitter();
  const running = once(events, 'run');
  const survives = shop.net.survives({
    run: () => {
      runs += 1;
      events.emit('run');
      return new Promise(() => {});
    },
    check: () => {},
  });
  // Bun blocks on `expect(...).rejects`, so it cannot come before `close()`.
  const stopped = survives.catch((error: unknown) => error);
  await running;
  await shop.net.close();
  expect(await stopped).toMatchObject({
    code: 'scenario_failed',
    message: 'The network was closed',
  });
  await expect(shop.net.survives(shop.scenario)).rejects.toThrow('The network was closed');
  expect(runs).toBe(1);
});
