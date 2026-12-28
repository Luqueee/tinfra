---
title: 'Test payment idempotency after a lost response'
description: 'Reproduce a billing reply that is lost after commit and verify that the retry leaves exactly one invoice and one order.'
group: Recipes
order: 210
seoTitle: 'Testing HTTP retries and idempotency with TypeScript | Tinfra'
---

Billing can save an invoice even if Checkout never receives the response. A timeout leaves the outcome uncertain: repeating the request could create a second invoice for the same purchase.

In this example, the client sends an idempotency key with each write, and Billing enforces its uniqueness in PostgreSQL. The test uses a proxy to interrupt the first reply after the transaction commits. No real payment provider is involved.

## The flow

```text title="Flow"
test  ->  Checkout  ->  drop-reply proxy  ->  Billing  ->  PostgreSQL
  1. Checkout posts the order's invoice through the proxy.
  2. Billing commits the invoice and replies 201.
  3. The proxy drops that reply once. Checkout answers 502.
  4. The test retries with the same key.
  5. Billing returns the same invoice; Checkout stores the order.
```

The first `502` tells the caller that Checkout could not complete the order. The database shows how far the request got: Billing has saved one invoice, but Checkout has no order yet. Retrying with the same key lets Checkout finish the purchase using the original invoice.

## Run it

Use Bun 1.5.0, Node.js 24, Go 1.25 or newer and a running Docker daemon. The clone follows `main`, which may differ from the release on npm:

```sh title="Terminal"
git clone https://github.com/Luqueee/tinfra.git
cd tinfra
bun install --frozen-lockfile
bun run example:go-checkout
```

The script runs the normal checkout, typed fixtures, the lost-response scenario in [`retry.test.ts`](https://github.com/Luqueee/tinfra/blob/v{{tinfraVersion}}/examples/go-checkout/retry.test.ts) and a Go test. In the lost-response scenario, Tinfra starts the example's Go proxy and configures Checkout to call Billing through it.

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

The test compares the invoice ID in the retry's `201` response with the ID stored before the retry. Repeating the request returns the same order, while changing the total returns `409`. A final query checks that exactly one invoice and one order exist. Checking the response alone would miss an extra write.

To test the failure path, remove the `ON CONFLICT` clause in `go/main.go` but keep `RETURNING id`. The unique constraint still prevents a duplicate, so the second insert fails instead of returning the existing invoice. Rerun the example and check that the assertion expecting `201` fails, then restore the query.

## Limits

The Go proxy drops one reply. For HTTP/1.1, the preview API [`network()`](/docs/tinfra/guides/network-failures) can simulate this and other faults without a custom proxy.

This test covers the two services and their database. A payment provider must also support idempotency. Verify its behavior separately in the provider's sandbox.
