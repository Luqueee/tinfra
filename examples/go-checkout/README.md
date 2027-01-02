# Go checkout with PostgreSQL

Checkout calls Billing to create an invoice before it records the order. Both are real Go HTTP services using the PostgreSQL 17 container owned by the Tinfra session. This example creates invoices in a test database; it never charges a payment provider.

From the Tinfra repository root, with Bun 1.5.0, Node 24, Go 1.25 or newer, and a local Docker daemon:

```sh
bun install --frozen-lockfile
bun run example:go-checkout
```

The command runs four scenarios:

1. **Normal checkout.** `checkout.test.ts` runs through `tinfra test`. The two tests send the same idempotency key with different totals. Both succeed because `isolate: 'test'` gives each test its own database and its own copies of Billing and Checkout. Tinfra infers the requested bindings from the callback, so the network that only `retry.test.ts` needs never starts.
2. **Typed fixtures.** `fixtures.test.ts` inserts an invoice with `db.client.insert('invoices', { idempotency_key, total_cents })`. PostgreSQL generates `id`, so the call omits it and gets it back. Checkout then reuses that invoice, a foreign-key violation is rejected by PostgreSQL, and the next test finds no rows. `schema.test.ts` runs first: it starts a database, runs the Go binary's `migrate` mode, and fails if `tinfra introspect` reads anything different from the hand-written `schema.ts` (which is not generated so that a clean checkout type-checks without Docker).
3. **Lost billing response.** `retry.test.ts` runs with plain `node --test`. Checkout reaches Billing through the `net` binding, a network that the project declares in `tinfra.config.ts`. The test runs two checks with two totals each. `check.idempotency` submits the same order again and expects the same answer, one invoice and one order. `check.resilience` drops the reply of Billing once, after it saved the invoice: Checkout answers 502, the retry of the caller reuses the invoice, and no duplicate appears. Both read the database through `sql` and fail if any earlier row changed or disappeared.
4. **Go tests with Tinfra-managed PostgreSQL.** `go-test.test.ts` starts two PostgreSQL containers and runs `TestBillingPostgres` concurrently with a different total and database URL for each run. Tinfra manages only the databases; the Go test exercises Billing directly without an HTTP listener or real charges. TAP diagnostics show each run's status and port.

Tinfra closes SQL pools and stops services before dropping the checkout databases. In the Go test scenario, both PostgreSQL containers remain alive until both tests settle, then Tinfra removes them.

To run only the Go test scenario:

```sh
bun run example:go-checkout:go-test
```
