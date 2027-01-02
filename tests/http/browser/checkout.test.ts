import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { bunTest } from 'tinfra/bun-test';
import { check } from 'tinfra/checks';
import { playwright } from 'tinfra/engines';
import { http, web } from 'tinfra/protocols';
import type { ObservedPage } from 'tinfra/protocols';
import { afterAll, beforeAll } from 'vitest';
import { z } from 'zod';
import { persisted } from '../../../examples/go-checkout/persisted';
import t from '../../../examples/go-checkout/tinfra.config';

// Needs Docker, Go and Chromium. The example has no frontend, so the test serves the smallest one.
const markup = `<!doctype html><button>Pay</button><script>
  const intent = new URLSearchParams(location.search).get('intent');
  document.querySelector('button').onclick = () => fetch('/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': intent },
    body: JSON.stringify({ totalCents: 4200 }),
  });
</script>`;

/** The page and its API on one origin, as a development server proxies them: no CORS. */
async function storefront(checkout: string) {
  const server = createServer(async (request, response) => {
    if (request.method !== 'POST') {
      response.writeHead(200, { 'content-type': 'text/html' }).end(markup);
      return;
    }
    const upstream = await fetch(new URL(request.url ?? '/', checkout), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': String(request.headers['idempotency-key']),
      },
      body: await text(request),
    });
    response
      .writeHead(upstream.status, { 'content-type': 'application/json' })
      .end(await upstream.text());
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    url: `http://127.0.0.1:${address.port}`,
    async [Symbol.asyncDispose]() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

// The project's migration runs in the working directory, as when `tinfra test` starts there.
const previous = process.cwd();
beforeAll(() =>
  process.chdir(fileURLToPath(new URL('../../../examples/go-checkout/', import.meta.url))),
);
afterAll(() => process.chdir(previous));

const sent = z.object({ totalCents: z.number() });
// What the page relies on, declared as its frontend would; the example exports no contract.
const createOrder = {
  method: 'POST',
  path: '/orders',
  responses: {
    201: z.object({ orderId: z.number(), invoiceId: z.number() }),
    502: z.object({ error: z.string() }),
  },
} as const;
const pay = (page: ObservedPage) => () => page.locate({ by: 'role', role: 'button' }).click();
const observe = (page: ObservedPage, intent: string) =>
  page.observe(createOrder, pay(page), {
    request: { body: sent },
    match: { headers: { 'idempotency-key': intent } },
  });
type Rows = Awaited<ReturnType<typeof persisted>>;

/** The rows that appeared. A changed or deleted old row is a violation too. */
function additions<Row>(before: Row[], after: Row[], id: (row: Row) => number) {
  const prior = new Map(before.map((row) => [id(row), row]));
  const added: Row[] = [];
  for (const row of after) {
    const old = prior.get(id(row));
    if (old === undefined) added.push(row);
    else {
      assert.deepEqual(row, old);
      prior.delete(id(row));
    }
  }
  assert.equal(prior.size, 0);
  return added;
}
const test = t.test(bunTest);

test(
  'pays once from the browser when billing’s accepted reply is lost',
  { timeout: 240_000 },
  async ({ checkout, billing, net, sql }) => {
    await using site = await storefront(checkout.url);
    await using browser = await web.launch(playwright());
    const pages = new Map<string, ObservedPage>();
    const open = async (intent: string) => {
      const existing = pages.get(intent);
      if (existing) return existing;
      const page = await browser.page({ baseUrl: site.url });
      await page.goto(`/?intent=${intent}`);
      pages.set(intent, page);
      return page;
    };

    await check.resilience({
      faults: http
        .faults(net)
        .loseReply({
          service: 'billing',
          method: 'POST',
          path: '/invoices',
          status: 201,
          // The control used this network first: break only this scenario's own intent.
          when: (request, { id }) => request.headers['idempotency-key'] === id,
        })
        .once(),
      given: (): Promise<Rows> => persisted(sql),
      run: async ({ id }) => observe(await open(id), id),
      // Whole tables: anything written under another key, or over an old row, is found.
      read: async ({ id, data }) => {
        const now = await persisted(sql);
        const invoices = additions(data.invoices, now.invoices, (row) => row.invoiceId);
        const orders = additions(data.orders, now.orders, (row) => row.orderId);
        for (const row of [...invoices, ...orders]) assert.equal(row.key, id);
        return { invoices, orders };
      },
      retryOnce: (attempt) => attempt.kind === 'response' && attempt.result.status === 502,
      verify({ attempts, result, state, fault }) {
        const order = result.expectStatus(201);
        assert.equal(order.source, 'network');
        assert.equal(state.invoices.length, 1);
        const [invoice] = state.invoices;
        assert.equal(invoice?.totalCents, order.request.body.totalCents);
        assert.deepEqual(state.orders, [{ ...invoice, orderId: order.data.orderId }]);
        assert.equal(invoice?.invoiceId, order.data.invoiceId);
        if (!fault) {
          assert.equal(attempts.length, 1);
          return;
        }
        assert.equal(fault.upstreamStatus, 201);
        const [first] = attempts;
        assert.equal(attempts.length, 2);
        assert.equal(first.kind, 'response');
        // The browser's exchange is Checkout's 502, not the 201 Billing answered.
        assert.equal(first.result.source, 'network');
        assert.equal(first.result.expectStatus(502).data.error, 'billing unavailable');
        assert.deepEqual(first.state.invoices, [invoice]);
        assert.deepEqual(first.state.orders, []);
      },
    });

    // Checkout calls Billing from the server, which is no exchange of the page.
    const page = await open('unseen');
    const invoices = { method: 'POST', path: '/invoices', responses: { 201: undefined } } as const;
    await assert.rejects(
      page.observe(
        invoices,
        async () => {
          await observe(page, 'unseen');
        },
        {
          capture: 'metadata',
          match: { origin: new URL(billing.url).origin },
          timeoutMs: 3000,
        },
      ),
      /did not complete/,
    );
  },
);
