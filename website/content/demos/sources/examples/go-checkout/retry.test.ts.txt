import assert from 'node:assert/strict';
import { check } from 'tinfra/checks';
import type { WithData } from 'tinfra/checks';
import { nodeTest } from 'tinfra/node-test';
import { http } from 'tinfra/protocols';
import t from '#project';
import { persisted } from '#persisted';

const test = t.test(nodeTest);

test('recovers a checkout whose billing reply is lost', async ({ checkout, net, sql }) => {
  type Before = {
    readonly totalCents: number;
    readonly rows: Awaited<ReturnType<typeof persisted>>;
  };
  const purchase = {
    cases: { small: 2500, large: 4200 },
    given: async ({ input }: { readonly input: number }): Promise<Before> => ({
      totalCents: input,
      rows: await persisted(sql),
    }),
    run: ({ id, data, signal }: WithData<Before>) =>
      checkout.client.createOrder.result(
        { headers: { 'idempotency-key': id }, body: { totalCents: data.totalCents } },
        { signal },
      ),
    // Cases share one database: every row written before this scenario has to stay as it was.
    read: async ({ id, data }: WithData<Before>) => {
      const now = await persisted(sql);
      const invoices = additions(data.rows.invoices, now.invoices, (row) => row.invoiceId);
      const orders = additions(data.rows.orders, now.orders, (row) => row.orderId);
      // One invoice of this intent, and at most its one order.
      for (const row of [...invoices, ...orders]) {
        assert.equal(row.key, id);
        assert.equal(row.totalCents, data.totalCents);
      }
      return { invoices, orders };
    },
  };

  await check.idempotency({
    ...purchase,
    verify({ results, state }) {
      const order = results[0].expectStatus(201).data;
      for (const result of results) assert.deepEqual(result.expectStatus(201).data, order);
      assert.equal(state.invoices.length, 1);
      const [invoice] = state.invoices;
      // One invoice ID in the invoice row, the order row and the response.
      assert.equal(invoice?.invoiceId, order.invoiceId);
      assert.deepEqual(state.orders, [{ ...invoice, orderId: order.orderId }]);
    },
  });

  const lost = http
    .faults(net)
    .loseReply({
      service: 'billing',
      method: 'POST',
      path: '/invoices',
      status: 201,
      // Only this scenario's own request: a late call from an earlier one carries another key.
      when: (request, { id }) => request.headers['idempotency-key'] === id,
    })
    .once();

  await check.resilience({
    ...purchase,
    faults: lost,
    retryOnce: (attempt) => attempt.kind === 'response' && attempt.result.status === 502,
    verify({ attempts, result, state, fault }) {
      const order = result.expectStatus(201).data;
      assert.equal(state.invoices.length, 1);
      const [invoice] = state.invoices;
      assert.equal(invoice?.invoiceId, order.invoiceId);
      assert.deepEqual(state.orders, [{ ...invoice, orderId: order.orderId }]);
      if (!fault) return; // The healthy run of each case.
      assert.equal(fault.upstreamStatus, 201);
      assert.equal(attempts.length, 2);
      const [first] = attempts;
      assert.equal(first.kind, 'response');
      assert.equal(first.result.expectStatus(502).data.error, 'billing unavailable');
      // Billing had charged, and Checkout had stored no order.
      assert.deepEqual(first.state.invoices, [invoice]);
      assert.deepEqual(first.state.orders, []);
    },
  });
});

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
