import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { playwright } from '../../../../../src/protocols/clients/web';
import { reservedBytes } from '../../../../../src/protocols/clients/web/exchange';
import { closeAll, json, opened, order, payment, post, script, startOrigin } from './origin';

// Firefox and WebKit: provenance and status only, read from the driver's own events.
describe.each(['firefox', 'webkit'] as const)('%s exchanges', (engine) => {
  let origin: Awaited<ReturnType<typeof startOrigin>>;
  let browser: Awaited<ReturnType<typeof opened>>;
  beforeAll(async () => {
    origin = await startOrigin({
      '/orders': json(201, { orderId: 7 }),
      '/payments/authorize': json(200, { accepted: true }, 100),
      '/moved': (_request, response) => void response.writeHead(307, { location: '/orders' }).end(),
    });
    browser = await opened(playwright(), origin.url, { browser: engine });
  }, 120_000);
  afterAll(async () => {
    await closeAll(browser?.close(), origin?.close());
  });

  it('refuses full observation before the action, without downgrading', async () => {
    await using page = await browser.page();
    let calls = 0;
    await expect(page.observe(order, () => void (calls += 1))).rejects.toThrow(
      'cannot bound response bodies',
    );
    expect(calls).toBe(0);
  }, 60_000);

  it('reports status with an unknown source for each named slot', async () => {
    await using page = await browser.page();
    const both = `${post('/orders', '{}')}; ${post('/payments/authorize', '{}')}`;
    const single = await page.observe(order, script(page, post('/orders', '{}')), {
      capture: 'metadata',
    });
    expect(single).toEqual({ status: 201, source: 'unknown', networkStatus: undefined });
    const moved = { ...order, path: '/moved' };
    const go = `window.sent = fetch('/moved', { method: 'POST', body: '{}' }); void 0`;
    const hop = await page.observe(moved, script(page, go), {
      capture: 'metadata',
    });
    expect(hop.status).toBe(307);
    await script(page, 'window.sent.then((reply) => reply.text())')();
    await expect(
      page.observe(payment, script(page, both), { capture: 'metadata' }),
    ).resolves.toMatchObject({ status: 200 });
    expect(reservedBytes()).toBe(0);
  }, 60_000);

  it('reads a cross-origin call that match.origin names, and says where it went without', async () => {
    await using page = await browser.page();
    await using other = await startOrigin({
      '/orders': (_request, response) =>
        void response.writeHead(201, { 'access-control-allow-origin': '*' }).end(),
    });
    const sent = script(page, `void fetch('${other.url}/orders', { method: 'POST' })`);
    const options = { capture: 'metadata', timeoutMs: 5000 } as const;
    const seen = await page.observe(order, sent, { ...options, match: { origin: other.url } });
    expect(seen.status).toBe(201);
    await expect(page.observe(order, sent, options)).rejects.toThrow(`went to ${other.url}`);
  }, 60_000);

  it('still rejects ambiguity, a missing exchange and a closed page', async () => {
    await using page = await browser.page();
    const options = { capture: 'metadata', timeoutMs: 1500 } as const;
    const twice = `${post('/orders', '{}')}; ${post('/orders', '{}')}`;
    await expect(page.observe(order, script(page, twice), options)).rejects.toThrow('ambiguous');
    await expect(page.observe(payment, () => undefined, options)).rejects.toThrow(
      'did not complete',
    );
    await expect(page.observe(order, () => page.close(), options)).rejects.toThrow('page closed');
  }, 60_000);
});
