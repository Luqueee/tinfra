import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import { lostReply } from '#project';
import { persisted } from '#persisted';

const test = lostReply.test(nodeTest);

test('retries checkout after billing commits but its reply is lost', async ({ use }) => {
  const checkout = await use('checkout');
  const purchase = { key: 'lost-reply-checkout', totalCents: 4200 };
  const input = {
    headers: { 'idempotency-key': purchase.key },
    body: { totalCents: purchase.totalCents },
  };
  const first = await checkout.client.result('createOrder', input);
  assert.equal(first.status, 502);
  assert.deepEqual(first.data, { error: 'billing unavailable' });

  // SQL joins the session Checkout already started; it does not open a second database.
  const [existingCheckout, sql] = await use(['checkout', 'sql']);
  assert.equal(existingCheckout, checkout);
  const before = await persisted(sql);
  const [invoice] = before.invoices;
  assert.ok(invoice);
  assert.deepEqual(before, {
    invoices: [{ invoiceId: invoice.invoiceId, ...purchase }],
    orders: [],
  });

  const retried = await checkout.client.result('createOrder', input);
  assert.equal(retried.status, 201);
  assert.equal(retried.data.invoiceId, invoice.invoiceId);

  const repeat = await checkout.client.result('createOrder', input);
  assert.equal(repeat.status, 201);
  assert.deepEqual(repeat.data, retried.data);
  const conflict = await checkout.client.result('createOrder', {
    ...input,
    body: { totalCents: purchase.totalCents + 1 },
  });
  assert.equal(conflict.status, 409);

  assert.deepEqual(await persisted(sql), {
    invoices: [invoice],
    orders: [{ ...retried.data, ...purchase }],
  });
});
