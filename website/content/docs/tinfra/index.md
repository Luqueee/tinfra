---
title: What is Tinfra?
description: Tinfra is an open-source integration testing toolkit for TypeScript that manages the services, databases and containers your tests depend on.
group: Get started
order: 10
seoTitle: 'Tinfra documentation: integration testing in TypeScript'
---

You can use Tinfra with Vitest, `node:test` or `bun:test` to test applications written in any language. For example, a TypeScript test can send a request to a Go service and check the invoice it saved in PostgreSQL.

In `tinfra.config.ts`, you give each service a name and specify its start command and readiness check. Tinfra starts the services your tests request and waits until they're ready. By default, tests share those services until the run ends, when Tinfra stops them. If each test has a private database, Tinfra starts a separate instance of any service that depends on it.

## Run your first test

The demo runs a local HTTP server with Node.js 24, so you don't need Docker. With access to the npm registry, run the following command in a directory that doesn't contain a `tinfra-demo` folder:

```sh title="Terminal"
npx tinfra create demo
```

The command creates `tinfra-demo`, installs its dependencies and runs the following test with `node:test`:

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

The demo's `tinfra.config.ts` binds the name `service` to a command that starts the server. Tinfra chooses a free port and supplies the address as `service.url`, so the test can use `fetch` without hard-coding a port. A successful run prints `✔ greets over HTTP`.

[See how the files fit together](/docs/tinfra/first-test), or explore how to [give each test its own database](#see-database-isolation) and [test a retry after a lost response](#test-a-retry-after-a-lost-response).

## Check a running service

If your API is already running, you can use `http.client` in an existing Vitest project with `tinfra` installed. Set `baseUrl` to the address of the API. This test needs neither a Tinfra config file nor Docker:

```ts title="health.test.ts"
import { expect, test } from 'vitest';
import { http } from 'tinfra';

const client = http.client({ baseUrl: 'http://127.0.0.1:3000' });

test('the service is healthy', async () => {
  const response = await client.get('/health');
  expect(response.status).toBe(200);
});
```

A `200` from `GET /health` is enough for this check. For setup instructions and an example that validates the response body against a contract, see [Test an HTTP service](/docs/tinfra/guides/http-contracts).

## What a project and a test look like

When tests write to a shared database, a row left by one test can change the result of another. This Vitest project uses a single PostgreSQL server in Docker and gives each test a private database.

The following files are excerpts from a larger setup. The [PostgreSQL recipe](/docs/tinfra/recipes/parallel-postgres-vitest) covers the dependencies, the `migrate.ts` file and the `npx tinfra introspect db` command that generates the schema.

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { docker, postgres, tinfra } from 'tinfra';
import { schema } from './.tinfra/db/schema';

export default tinfra.use(docker()).bind(
  'db',
  postgres({
    migrate: [process.execPath, fileURLToPath(new URL('./migrate.ts', import.meta.url))],
  }),
  { schema, isolate: 'test' },
);
```

The project registers PostgreSQL under the name `db`. This association is called a binding. The generated `schema` supplies the types for `db.client`, and `isolate: 'test'` connects each test's client to a separate database.

```ts title="users.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('stores a user', async ({ db }) => {
  await db.client.insert('users', { id: 1, name: 'Ana' });
  expect(await db.client.count('users')).toBe(1);
});

test('starts with an empty table', async ({ db }) => {
  expect(await db.client.count('users')).toBe(0);
});
```

## See database isolation

Tinfra runs the migration once on a template database. In this example, the migration creates an empty `users` table. Each copy starts with that table, so inserting Ana in one copy leaves the other empty.

The table compares the results when the insert runs first. In the shared database, the migration runs at startup (`migrateOn: 'start'`) and the row remains in place between tests.

| Database           | First test | Second test expects 0 users    |
| ------------------ | ---------- | ------------------------------ |
| Shared, no cleanup | 1 user     | **Fails**: Ana is still there  |
| `isolate: 'test'`  | 1 user     | **Passes**: the table is empty |

With isolation enabled, both tests pass in either order. Neither test has to delete the other's data.

## Test a retry after a lost response

A request can succeed on the server even when the caller receives an error. In the [Go checkout example](/docs/tinfra/recipes/retry-after-lost-response#demo-lost-retry), the test uses Tinfra to route requests from Checkout to Billing through the example's own proxy. The proxy drops the reply after Billing saves the invoice.

The test retries the purchase with the same idempotency key and checks that Billing returns the original invoice. It also queries PostgreSQL to confirm that the retry left exactly one invoice and one order.

Check [requirements and compatibility](/docs/tinfra/requirements) before adding Tinfra to a project, or browse [more runnable examples](/docs/tinfra/examples/catalog). Source and releases are on [GitHub](https://github.com/Luqueee/tinfra) and [npm](https://www.npmjs.com/package/tinfra). Coding agents can start at [Use Tinfra from a coding agent](/docs/tinfra/ai-agents) or the [Markdown index](/docs/tinfra/llms.txt).

## Find your guide

| You want to                                                | Read                                                                                                                                               |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test an HTTP API, with or without a contract               | [Test an HTTP service](/docs/tinfra/guides/http-contracts)                                                                                         |
| Share one service between several tests                    | [Share services between tests](/docs/tinfra/guides/projects)                                                                                       |
| Test PostgreSQL or MySQL                                   | [Test a PostgreSQL or MySQL database](/docs/tinfra/guides/storage)                                                                                 |
| Test MongoDB                                               | [Test a MongoDB database](/docs/tinfra/guides/mongodb)                                                                                             |
| Test Redis or a compatible cache                           | [Test a Redis-compatible cache](/docs/tinfra/guides/cache)                                                                                         |
| Test files in object storage                               | [Test object storage](/docs/tinfra/guides/object-storage)                                                                                          |
| Test pages with Playwright or Puppeteer                    | [Test a site in a browser](/docs/tinfra/guides/browser)                                                                                            |
| Call a gRPC service                                        | [Call a gRPC method](/docs/tinfra/guides/rpc)                                                                                                      |
| Generate a client from your service or an OpenAPI document | [Generate a contract](/docs/tinfra/guides/generation)                                                                                              |
| Look up a command or flag                                  | [CLI](/docs/tinfra/reference/cli)                                                                                                                  |
| Isolate PostgreSQL in parallel Vitest runs                 | [Isolate PostgreSQL databases](/docs/tinfra/recipes/parallel-postgres-vitest)                                                                      |
| Test a retry after a lost response                         | [Test retries and lost responses](/docs/tinfra/guides/network-failures)                                                                            |
| Test a Go or mixed-language backend                        | [Test a Go backend](/docs/tinfra/recipes/go-backend), [polyglot services](/docs/tinfra/recipes/polyglot-services)                                  |
| Run a Compose file                                         | [Run Docker Compose services](/docs/tinfra/guides/compose)                                                                                         |
| Run in CI                                                  | [GitHub Actions](/docs/tinfra/guides/ci)                                                                                                           |
| Compare with other tools                                   | [Testcontainers](/docs/tinfra/compare/testcontainers), [Compose](/docs/tinfra/compare/docker-compose), [Supertest](/docs/tinfra/compare/supertest) |
| Browse runnable projects                                   | [Example projects](/docs/tinfra/examples/catalog)                                                                                                  |
