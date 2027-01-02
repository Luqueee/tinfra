import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  closeAll,
  drivers,
  html,
  json,
  opened,
  order,
  post,
  script,
  send,
  startOrigin,
} from './origin';

const text = z.string();
const get = (path: string) => ({ method: 'GET', path, responses: { 200: text } }) as const;
const request = (path: string) => `fetch(${JSON.stringify(path)}).then((r) => r.text())`;
const worker = `
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => event.waitUntil(clients.claim()));
  self.addEventListener('fetch', (event) => {
    const path = new URL(event.request.url).pathname;
    if (path === '/made') event.respondWith(new Response('"worker"', {
      headers: { 'content-type': 'application/json' } }));
    if (path === '/through') event.respondWith(fetch(event.request));
  });`;
const install = `navigator.serviceWorker.register('/worker.js').then(() =>
  new Promise((done) => navigator.serviceWorker.controller ? done() :
    navigator.serviceWorker.addEventListener('controllerchange', () => done())))`;

const routes: Parameters<typeof startOrigin>[0] = {
  '/cached': (_request, response) => send(response, 200, '"c"', { 'cache-control': 'max-age=60' }),
  '/checked': (incoming, response) => {
    if (incoming.headers['if-none-match'] === '"v"') response.writeHead(304).end();
    else send(response, 200, '"r"', { 'cache-control': 'no-cache', etag: '"v"' });
  },
  '/worker.js': (_request, response) =>
    send(response, 200, worker, { 'content-type': 'text/javascript' }),
  '/made': json(200, 'origin'),
  '/through': json(200, 'origin'),
  // Each tab's own reply, to tell whose was read.
  '/orders': (incoming, response) => {
    const tab = new URL(incoming.url ?? '/', 'http://origin').searchParams.get('tab') ?? '7';
    send(response, 201, `{"orderId":${tab}}`);
  },
  '/submitted': json(201, { orderId: 9 }),
};

describe.each(drivers)('%s provenance', (_name, driver) => {
  let origin: Awaited<ReturnType<typeof startOrigin>>;
  let other: Awaited<ReturnType<typeof startOrigin>>;
  let browser: Awaited<ReturnType<typeof opened>>;
  beforeAll(async () => {
    other = await startOrigin({
      '/orders': (_request, response) =>
        send(response, 201, '{"orderId":1}', {
          'access-control-allow-origin': '*',
        }),
      '/frame': (_request, response) =>
        send(
          response,
          200,
          `<script>fetch('${origin.url}/orders', { method: 'POST', mode: 'no-cors' })</script>`,
          html,
        ),
    });
    origin = await startOrigin(routes);
    browser = await opened(driver(), origin.url);
  }, 120_000);
  afterAll(async () => {
    await closeAll(browser?.close(), origin?.close(), other?.close());
  });

  it.each([
    ['/cached', 'cache', undefined],
    ['/checked', 'revalidated', 304],
  ])(
    'tells %s apart from the network',
    async (path, source, networkStatus) => {
      await using page = await browser.page();
      const first = await page.observe(get(path), script(page, `void ${request(path)}`));
      expect([first.source, first.networkStatus]).toEqual(['network', 200]);
      await script(page, request(path))();
      const again = await page.observe(get(path), script(page, `void ${request(path)}`));
      expect([again.status, again.source, again.networkStatus]).toEqual([
        200,
        source,
        networkStatus,
      ]);
      expect(again.expectStatus(200).data).toBe(first.expectStatus(200).data);
    },
    60_000,
  );

  it('reports a worker reply with no network status, even when the worker fetched', async () => {
    await using page = await browser.page();
    await script(page, install)();
    origin.ledger.length = 0;
    const made = await page.observe(get('/made'), script(page, `void ${request('/made')}`));
    expect([made.source, made.networkStatus]).toEqual(['service-worker', undefined]);
    expect(made.expectStatus(200).data).toBe('worker');
    expect(origin.ledger).toEqual([]);
    const through = await page.observe(
      get('/through'),
      script(page, `void ${request('/through')}`),
    );
    expect([through.source, through.networkStatus]).toEqual(['service-worker', undefined]);
    expect(origin.ledger).toEqual(['GET /through']);
  }, 60_000);

  it('keeps identical requests of concurrent tabs apart', async () => {
    const tabs = await Promise.all([browser.page(), browser.page(), browser.page()]);
    origin.ledger.length = 0;
    const results = await Promise.all(
      tabs.map((page, at) => page.observe(order, script(page, post(`/orders?tab=${at}`, '{}')))),
    );
    expect(results.map((result) => result.expectStatus(201).data.orderId)).toEqual([0, 1, 2]);
    expect(origin.ledger).toEqual(['POST /orders', 'POST /orders', 'POST /orders']);
    await Promise.all(tabs.map((page) => page.close()));
  }, 60_000);

  it('observes a navigation made by a form', async () => {
    await using page = await browser.page();
    const submit = `const form = document.createElement('form');
      form.method = 'post'; form.action = '/submitted'; document.body.append(form); form.submit()`;
    const result = await page.observe({ ...order, path: '/submitted' }, script(page, submit));
    expect(result.expectStatus(201).data.orderId).toBe(9);
  }, 60_000);

  it('does not take a request to another origin, or from its frame, as the page’s own', async () => {
    await using page = await browser.page();
    const cross = `void fetch('${other.url}/orders', { method: 'POST' })`;
    await expect(page.observe(order, script(page, cross), { timeoutMs: 1500 })).rejects.toThrow(
      'did not complete',
    );
    const framed = `const frame = document.createElement('iframe');
      frame.src = '${other.url.replace('127.0.0.1', 'localhost')}/frame';
      document.body.append(frame)`;
    origin.ledger.length = 0;
    await expect(page.observe(order, script(page, framed), { timeoutMs: 2000 })).rejects.toThrow(
      'did not complete',
    );
    expect(origin.ledger).toEqual(['POST /orders']);
  }, 60_000);

  it('reads status and provenance without reading bodies on request', async () => {
    await using page = await browser.page();
    const result = await page.observe(order, script(page, post('/orders', 'not json')), {
      capture: 'metadata',
    });
    expect(result).toEqual({ status: 201, source: 'network', networkStatus: 201 });
  }, 60_000);
});
