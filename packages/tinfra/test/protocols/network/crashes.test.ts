import { expect, it } from 'vitest';
import { http } from '../../../src/protocols/clients/http';
import { open } from '../../../src/runtime/environment';
import { network } from '../../../src/protocols/network';
import type { SurvivalReport } from '../../../src/protocols/network';
import { noResponse } from '../checks/fakes';
import { fragile, openShop, patience, summary } from './shop';

const advice =
  'The application should accept or refuse each client, not crash. ' +
  'If you expect this, set `allowCrashes: true`';

const twice = ({ tries }: SurvivalReport) => tries.find(({ fault }) => fault === 'twice at once');

/** The shop, but a second purchase of an order that is still running gets `second`. */
async function openBusyShop(second: () => unknown) {
  const shop = await openShop();
  const buying = new Set<string>();
  const run = async (id: string, total: number) => {
    if (buying.has(id)) return second();
    buying.add(id);
    try {
      return await shop.buy(id, total);
    } finally {
      buying.delete(id);
    }
  };
  return { ...shop, scenario: { ...shop.scenario, run } };
}

const typedClient = (status: number) => {
  const client = http.client({
    baseUrl: 'http://shop.test',
    contract: http.define({
      buy: { method: 'POST', path: '/orders', responses: { 201: undefined } },
    }),
    fetch: async () => new Response(null, { status }),
  });
  return () => client.call('buy');
};

it.each([
  ['answers 500', '500', () => new Response(null, { status: 500 })],
  [
    'closes the connection',
    'fetch failed',
    () => {
      throw new TypeError('fetch failed');
    },
  ],
  ['makes a typed client throw', '500', typedClient(500)],
  [
    'throws a 500 `Response`',
    '500',
    () => {
      throw new Response(null, { status: 500 });
    },
  ],
  [
    'gets no response, with a marked error that is no `TypeError`',
    'no response (connection_lost)',
    () => {
      throw noResponse('connection_lost');
    },
  ],
  [
    'answers 500 and cuts the body',
    '500',
    () =>
      new Response(new ReadableStream({ start: (body) => body.error(new Error('cut')) }), {
        status: 500,
      }),
  ],
  [
    'makes a client throw before the body ends',
    '500',
    () => {
      const response = new Response(new ReadableStream(), { status: 500 });
      throw Object.assign(new Error('refused'), { response });
    },
  ],
])(
  'breaks twice at once when the application %s, even if `check` holds',
  async (_, said, crash) => {
    await using shop = await openBusyShop(crash);
    const report = await fragile(shop.net.survives(shop.scenario));
    expect(summary(report)).toEqual(['twice at once']);
    expect(twice(report)).toMatchObject({ wrong: advice, clients: ['201', said] });
    expect(String(report)).toContain(
      `✗ example: two clients at once\n    The clients saw 201 and ${said}\n    ${advice}`,
    );

    const allowed = await shop.net.survives({ ...shop.scenario, allowCrashes: true });
    expect(twice(allowed)?.result).toBe('passed');
  },
);

it.each([
  ['answers 409', () => new Response(null, { status: 409 })],
  ['makes a typed client throw for 409', typedClient(409)],
])('passes when the application %s to the second client', async (_, refuse) => {
  await using shop = await openBusyShop(refuse);
  const report = await shop.net.survives(shop.scenario);
  expect(twice(report)).toMatchObject({ result: 'passed', clients: ['201', '409'] });
});

it('breaks twice at once when the client that tries again crashes', async () => {
  await using net = await open(network());
  const statuses = [201, 409, 409, 500];
  const report = await fragile(
    net.survives({
      run: () => new Response(null, { status: statuses.shift() ?? 201 }),
      check: () => {},
      patience,
    }),
  );
  expect(twice(report)).toMatchObject({ wrong: advice, clients: ['409', '409', '500'] });
});

it('keeps the words of `check` when a client also crashed', async () => {
  await using net = await open(network());
  let writes = 0;
  const report = await fragile(
    net.survives({
      // The third request is the second client of `twice at once`.
      run: () => new Response(null, { status: ++writes === 3 ? 500 : 201 }),
      check: () => {
        if (writes > 1) throw new Error('two orders');
      },
      patience,
    }),
  );
  expect(twice(report)).toMatchObject({ wrong: 'two orders', clients: ['201', '500'] });
});

it('breaks a small change that crashes, whatever `allowCrashes` says', async () => {
  await using shop = await openShop();
  const report = await fragile(
    shop.net.survives({
      ...shop.scenario,
      allowCrashes: true,
      changes: 1,
      run: (id, total) => (total === 0 ? new Response(null, { status: 500 }) : shop.buy(id, total)),
      check: () => {},
    }),
  );
  expect(report.broken.map(({ variant, fault }) => [variant, fault])).toEqual([
    ['example: 0', undefined],
  ]);
});

it('passes an application that answers 503 while its service is unreachable', async () => {
  await using shop = await openShop();
  const report = await shop.net.survives({
    ...shop.scenario,
    run: async (id, total) => {
      const response = await shop.buy(id, total);
      return response.ok ? response : new Response(null, { status: 503 });
    },
  });
  expect(report.tries.map(({ fault, clients }) => [fault, clients])).toContainEqual([
    'unreachable',
    ['503', '201'],
  ]);
  expect(report.broken).toEqual([]);
});

/** A 500 whose `response` is no longer there once its body is consumed. */
function unreadableOnceDrained() {
  const answer = new Response('down', { status: 500 });
  return {
    get response() {
      return answer.bodyUsed ? undefined : answer;
    },
  };
}

it('reads a `response` getter before the body is consumed', async () => {
  await using net = await open(network());
  await expect(
    net.survives({ run: unreadableOnceDrained, check: () => {}, patience }),
  ).rejects.toThrow('fails on its own, before breaking anything: the client saw 500');
});
