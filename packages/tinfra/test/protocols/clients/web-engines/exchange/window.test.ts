import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { reservedBytes } from '../../../../../src/protocols/clients/web/exchange';
import { cart, drivers, json, order, payment, post, script, startOrigin } from './origin';
import { arrival, harness } from './harness';

const clicked = `{
  const button = document.createElement('button');
  button.dataset.testid = 'pay';
  button.textContent = 'Pay';
  button.onclick = () => {
    void fetch('/orders', { method: 'POST', body: '{"totalCents":4200}' });
    const xhr = new XMLHttpRequest();
    xhr.open('DELETE', '/cart');
    xhr.send();
    void fetch('/payments/authorize', { method: 'POST' });
  };
  document.body.replaceChildren(button);
}`;

const pay = z.object({ totalCents: z.number() });

describe.each(drivers)('%s observation window', (_name, driver) => {
  const { fresh, ledger } = harness(driver);

  it('validates one exchange and its request body', async () => {
    await using page = await fresh();
    const result = await page.observe(order, script(page, post('/orders', '{"totalCents":4200}')), {
      request: { body: pay },
    });
    expect(result.request.body.totalCents).toBe(4200);
    const accepted = result.expectStatus(201);
    expect(accepted.data.orderId).toBe(7);
    expect([accepted.source, accepted.networkStatus]).toEqual(['network', 201]);
    expect(() => result.expectStatus(409)).toThrow('POST /orders: expected HTTP 409, got 201');
    expect(ledger()).toEqual(['POST /orders']);
    expect(reservedBytes()).toBe(0);
  }, 60_000);

  it('names the results of one click that completes in reverse order', async () => {
    await using page = await fresh();
    await script(page, clicked)();
    let calls = 0;
    const results = await page.observe({ order, cart, payment }, async () => {
      calls += 1;
      await page.locate({ by: 'testId', id: 'pay' }).click();
    });
    expect(results.order.expectStatus(201).data.orderId).toBe(7);
    expect(results.cart.expectStatus(204).data).toBeUndefined();
    expect(results.payment.expectStatus(200).data.accepted).toBe(true);
    expect(calls).toBe(1);
    expect(ledger().toSorted()).toEqual([
      'DELETE /cart',
      'POST /orders',
      'POST /payments/authorize',
    ]);
  }, 60_000);

  it('rejects the group at the deadline, naming the missing slot', async () => {
    await using page = await fresh();
    await expect(
      page.observe({ order, payment }, script(page, post('/orders', '{}')), { timeoutMs: 1500 }),
    ).rejects.toThrow('"payment" POST /payments/authorize did not complete within 1500ms');
    expect(ledger()).toEqual(['POST /orders']);
    expect(reservedBytes()).toBe(0);
  }, 60_000);

  it('rejects a second candidate instead of choosing', async () => {
    await using page = await fresh();
    const twice = `${post('/orders', '{}')}; ${post('/orders', '{}')}`;
    await expect(page.observe(order, script(page, twice))).rejects.toThrow('ambiguous');
  }, 60_000);

  it('excludes a request that started before it was armed', async () => {
    await using page = await fresh();
    const arrived = arrival();
    await script(page, `window.old = fetch('/gated', { method: 'POST' }); void 0`)();
    const release = await arrived;
    // It completes inside the window; its start was outside.
    const completing = async () => {
      release();
      await script(page, 'window.old.then((reply) => reply.text())')();
    };
    await expect(
      page.observe({ ...order, path: '/gated' }, completing, { timeoutMs: 1500 }),
    ).rejects.toThrow('did not complete');
    const later = await page.observe(order, script(page, post('/orders', '{}')));
    expect(later.status).toBe(201);
  }, 60_000);

  it('separates candidates by an observable header', async () => {
    await using page = await fresh();
    const both = `for (const tenant of ['a', 'b'])
      void fetch('/refused', { method: 'POST', headers: { 'x-tenant': tenant } })`;
    const result = await page.observe({ ...order, path: '/refused' }, script(page, both), {
      match: { headers: { 'X-Tenant': 'b' } },
    });
    expect(result.expectStatus(409).data.reason).toBe('stock');
  }, 60_000);

  it('treats a redirect as a sequence of exchanges', async () => {
    await using page = await fresh();
    const moved = { ...order, path: '/moved', responses: { 307: undefined } } as const;
    const go = script(
      page,
      `window.sent = fetch('/moved', { method: 'POST', body: '{}' }); void 0`,
    );
    await expect(page.observe(moved, go)).rejects.toThrow('307 redirect');
    const hop = await page.observe(moved, go, { capture: 'metadata' });
    expect(hop.status).toBe(307);
    await script(page, 'window.sent.then((reply) => reply.text())')();
    const target = await page.observe(order, go);
    expect(target.expectStatus(201).data.orderId).toBe(7);
  }, 60_000);

  it('fails on an undeclared status or incomplete JSON', async () => {
    await using page = await fresh();
    const teapot = { ...order, path: '/teapot' } as const;
    await expect(page.observe(teapot, script(page, post('/teapot', '{}')))).rejects.toThrow(
      'POST /teapot: HTTP request failed with status 418',
    );
    const broken = { ...order, path: '/broken' } as const;
    await expect(page.observe(broken, script(page, post('/broken', '{}')))).rejects.toThrow(
      'not valid JSON',
    );
    expect(reservedBytes()).toBe(0);
  }, 60_000);
});

describe.each(drivers)('%s observation requests and origins', (_name, driver) => {
  const { fresh } = harness(driver);

  it('refuses to select by a header the browser does not report, before acting', async () => {
    await using page = await fresh();
    let calls = 0;
    const options = { match: { headers: { Cookie: 'a=1' } } };
    await expect(page.observe(order, () => void (calls += 1), options)).rejects.toThrow(
      'cannot tell requests apart by "Cookie"',
    );
    expect(calls).toBe(0);
  }, 60_000);

  it('does not give a multipart request body without its files', async () => {
    await using page = await fresh();
    const upload = script(
      page,
      `const form = new FormData(); form.append('file', new Blob(['x']), 'a.txt');
      void fetch('/orders', { method: 'POST', body: form })`,
    );
    await expect(page.observe(order, upload, { request: { body: z.string() } })).rejects.toThrow(
      'leaves out its files',
    );
    expect(reservedBytes()).toBe(0);
  }, 60_000);

  it('matches against the origin the page is on when it observes', async () => {
    await using other = await startOrigin({ '/orders': json(201, { orderId: 2 }) });
    await using page = await fresh();
    await page.goto(other.url);
    const sent = script(page, post('/orders', '{}'));
    expect((await page.observe(order, sent)).expectStatus(201).data.orderId).toBe(2);
    const named = await page.observe({ order }, sent);
    expect(named.order.expectStatus(201).data.orderId).toBe(2);
  }, 60_000);
});
