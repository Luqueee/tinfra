import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from '#project';
import { persisted } from '#persisted';

const test = t.test(nodeTest);

// Both tests reuse the key with a different total. A shared database would return 409.
for (const totalCents of [2500, 4200]) {
  test(`creates a ${totalCents}-cent order in its own database`, async ({ checkout, sql }) => {
    const purchase = { key: 'checkout', totalCents };
    const result = await checkout.client.result('createOrder', {
      headers: { 'idempotency-key': purchase.key },
      body: { totalCents },
    });
    assert.equal(result.status, 201);
    assert.deepEqual(await persisted(sql), {
      invoices: [{ invoiceId: result.data.invoiceId, ...purchase }],
      orders: [{ ...result.data, ...purchase }],
    });
  });
}
