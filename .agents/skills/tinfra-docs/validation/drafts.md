# Validation drafts

These six independent excerpts test the editorial standard. The headings identify the reader's task. They are not a sequence to publish together.

## Introduction: Integration testing with Tinfra

Tinfra manages the services, databases and containers your integration tests depend on. You write the tests in TypeScript with Vitest, `node:test` or `bun:test`, regardless of the language your application uses.

For example, a test can send an HTTP request to a Go service and check the row it writes to PostgreSQL. The project configuration describes how to start the service and where it gets its database URL. Tinfra waits for the configured readiness check before the test makes its request.

[Run a local HTTP test](/docs/tinfra/first-test/) without Docker, or [test a Go backend](/docs/tinfra/recipes/go-backend/) with its dependencies.

## Getting started: Run an HTTP test

Use Node.js 24 with npm and access to the npm registry. From a directory that does not contain `tinfra-demo`, run:

```sh title="Terminal"
npx tinfra create demo
```

The command creates `tinfra-demo`, installs its dependencies and runs a test against a local Node.js server. No Docker installation is required.

Open `tinfra-demo/greeting.test.ts`. The callback receives the address of the server Tinfra started for the test:

```ts title="greeting.test.ts"
import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from './tinfra.config.ts';

const test = t.test(nodeTest);

test('greets over HTTP', async ({ service }) => {
  const response = await fetch(service.url);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'Hello, Tinfra!');
});
```

The test checks both the status and the response body. Change the expected greeting to `Hello, world!` without changing the server, then run the test again:

```sh title="Terminal"
cd tinfra-demo
npm test
```

The status assertion still passes. The second assertion fails because the server returned `Hello, Tinfra!`. Restore the original greeting and run `npm test` again from the same directory. The test passes.

## Concept: Database isolation in PostgreSQL

Two tests can use the same PostgreSQL server without reading each other's writes. With `isolate: 'test'`, Tinfra runs the migrations on a template database and gives each test a separate copy. Both copies contain the schema and any rows the migration inserted.

If the migration creates an empty `users` table, one test can insert a row with ID `1` and another can insert the same ID. Each insert satisfies the primary key constraint in its own database. A second insert of that ID in the same copy would still violate the constraint.

Use `isolate: 'suite'` when tests in a file should share their changes. Separate files still get separate copies. [Run the two-file example](/docs/tinfra/recipes/parallel-postgres-vitest/) to compare isolated and shared databases.

## Recipe: Retry checkout after a lost response

An HTTP error does not tell the caller whether Billing saved the invoice. Retrying with a new purchase identifier could create another invoice for the same order.

In `examples/go-checkout`, a Go proxy forwards the request to Billing and drops the first successful reply. The test uses `t.with` to route Checkout through that proxy. Checkout returns `502` even though the invoice is already in PostgreSQL.

The test reads the invoice before retrying with the same idempotency key and amount. Billing recognizes the purchase and returns the original invoice. Checkout can now save the order and respond with `201`.

The response includes the original invoice ID, but that alone would not reveal an extra write. The test queries both tables to confirm that the purchase produced exactly one invoice and one order.

[Run the checkout example](/docs/tinfra/recipes/retry-after-lost-response/) to inspect the proxy and the database assertions.

## API reference: `external(outputs)`

Import `external` from `tinfra`. It returns a resource description for a system managed outside the test run.

```ts
import { external, tinfra } from 'tinfra';

export default tinfra.bind('inventory', external({ url: 'http://127.0.0.1:3000' }));
```

`outputs` is a `Record<string, string>`. The resource exposes the supplied keys as named outputs. Here, `bind` names the resource `inventory`, so a test that requests it reads the URL from `inventory.url`.

Tinfra does not start or stop the service, check its availability or reset its data. Tests that write to the service must arrange their own cleanup.

## Troubleshooting: The demo directory already exists

If `npx tinfra create demo` reports that `tinfra-demo` already exists, the command has left the existing path unchanged. Check its contents before deciding whether to reuse it.

If it contains a trusted demo you created earlier, run `npm test` inside that project. To create a separate demo, run `npx tinfra create demo` from another directory that does not contain a path named `tinfra-demo`. The new project runs its own HTTP test; the original directory remains untouched.
