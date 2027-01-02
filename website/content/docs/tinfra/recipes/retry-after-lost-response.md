---
title: 'Test payment idempotency after a lost response'
description: 'Reproduce a billing reply that is lost after commit and verify that the retry leaves exactly one invoice and one order.'
group: Recipes
order: 210
seoTitle: 'Testing HTTP retries and idempotency with TypeScript | Tinfra'
---

Billing can save an invoice even if Checkout never receives the response. A timeout leaves the outcome uncertain: repeating the request could create a second invoice for the same purchase.

In this example, the client sends an idempotency key with each write, and Billing enforces its uniqueness in PostgreSQL. The test puts Tinfra's [`network()`](/guides/network-failures) in front of Billing and loses the first reply after the transaction commits. No real payment provider is involved.

## The flow

```text title="Flow"
test  ->  Checkout  ->  network()  ->  Billing  ->  PostgreSQL
  1. Checkout posts the order's invoice through the network.
  2. Billing commits the invoice and replies 201.
  3. The fault drops that reply once. Checkout answers 502.
  4. `retryOnce` sends the purchase again with the same key.
  5. Billing returns the same invoice; Checkout stores the order.
```

The first `502` tells the caller that Checkout could not complete the order. The database shows how far the request got: Billing has saved one invoice, but Checkout has no order yet. Retrying with the same key lets Checkout finish the purchase using the original invoice.

## Run it

Use Bun 1.5.0, Node.js 24, Go 1.25 or newer and a running Docker daemon. The clone follows `main`, which may differ from the release on npm:

```sh title="Terminal"
git clone https://github.com/tinfra-dev/tinfra.git
cd tinfra
bun install --frozen-lockfile
bun run example:go-checkout
```

The script runs the normal checkout, typed fixtures, the lost-response scenario in [`retry.test.ts`](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/examples/go-checkout/retry.test.ts) and a Go test. The project declares `network({ services: { billing: ref(billing, 'url') } })` and gives Checkout `ref(net, 'billing')` as Billing's address.

[tinfra-demo:lost-retry]

## Wrong and right

Without a unique constraint, the following insert would create a new invoice on every retry. This is an illustration of the failure, not the query used in the repository:

```sql title="Incorrect (illustration)"
INSERT INTO invoices (idempotency_key, total_cents) VALUES ($1, $2) RETURNING id;
```

Billing declares `idempotency_key` as `UNIQUE`. Its query returns the existing invoice ID when the key and total match:

```sql title="Billing query in examples/go-checkout/go/main.go"
INSERT INTO invoices (idempotency_key, total_cents)
VALUES ($1, $2) ON CONFLICT (idempotency_key) DO UPDATE
SET idempotency_key = EXCLUDED.idempotency_key
WHERE invoices.total_cents = EXCLUDED.total_cents RETURNING id;
```

If the client reuses the key with a different total, the `WHERE` condition prevents the update. The query returns no row and Billing responds with `409`.

## What the test asserts

The test checks two cases, 2,500 and 4,200 cents. `read` compares the invoices and orders before and after each scenario: old rows must not change, and new rows must carry this scenario's key and total.

`check.idempotency` submits a purchase once, twice in a row and twice at once. Every reply must be `201` with the same order, and the order row must link to the invoice and order IDs in that reply. Counting rows alone would not show that the saved order is the one the client was told about.

`check.resilience` then loses Billing's `201` once:

```ts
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
```

`retryOnce` sends the same intent again after a `502`. The test asserts that there were two attempts, that the first one left one invoice and no order, and that the final order links to that invoice.

To test the failure path, remove the `ON CONFLICT` clause of the invoice insert in `go/main.go` but keep `RETURNING id`. The unique constraint still prevents a duplicate, so a second submission of the same key fails instead of returning the existing invoice. Rerun the example and check that it fails, then restore the query.

## Limits

The fault loses one reply, on HTTP/1.1. `network()` is a preview; see [Test retries and lost responses](/guides/network-failures).

This test covers the two services and their database. A payment provider must also support idempotency. Verify its behavior separately in the provider's sandbox.
