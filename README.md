<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/tinfra-dark.svg">
    <img src=".github/assets/tinfra-light.svg" width="228" alt="Tinfra">
  </picture>
</h1>

<p align="center">Integration testing with real infrastructure.</p>

<p align="center">
  <a href="https://luqueee.dev/docs/tinfra/">Docs</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#examples">Examples</a> ·
  <a href="https://www.npmjs.com/package/tinfra">npm</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/tinfra"><img src="https://img.shields.io/npm/v/tinfra?color=22685d" alt="Tinfra version on npm"></a>
  <a href="https://github.com/Luqueee/tinfra/actions/workflows/ci.yml"><img src="https://github.com/Luqueee/tinfra/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/tinfra?color=22685d" alt="MIT license"></a>
</p>

Tinfra is an open-source integration testing toolkit for TypeScript. It starts the services, databases and containers your tests need and releases them when the tests finish.

Use Vitest, `node:test` or `bun:test` to test applications written in any language. A single test can send an HTTP request to a Go service and check the row it wrote to PostgreSQL.

> **Experimental.** APIs and platform support may change before 1.0. The demo uses the published npm release. This repository may contain unreleased changes.

## Getting started

With Node.js 24, npm and access to the npm registry, run this in a directory that doesn't contain `tinfra-demo`:

```sh
npx tinfra create demo
```

The command creates `./tinfra-demo`, installs Tinfra as a development dependency and runs `greeting.test.ts` with `node:test`. You don't need Docker or a separate CLI installation.

```ts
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

A successful run reports `✔ greets over HTTP`. Run the test again from the generated directory:

```sh
cd tinfra-demo
npm test
```

To see what the test catches, change the expected greeting in `greeting.test.ts` and rerun `npm test`. The server still returns `200`, but the body assertion fails. Restore the greeting afterward.

<details>
<summary>Use pnpm or Bun</summary>

Run `pnpm dlx tinfra create demo` or `bunx tinfra create demo`. Inside `tinfra-demo`, use `pnpm test` or `bun run test` respectively. Both paths still require Node.js. The command never overwrites an existing directory.

</details>

For an existing project, [install Tinfra for your runner](packages/tinfra/README.md#installation). `npx tinfra add .` inspects the project without running its code and asks before writing a configuration. You supply the tests.

## How it works

The demo's `tinfra.config.ts` gives the local HTTP server the name `service`. When a test requests that binding, Tinfra starts `service/server.js` on an available port and waits for it to accept connections. The test receives the address as `service.url`.

```ts
import { fileURLToPath } from 'node:url';
import { tinfra, service } from 'tinfra';

export default tinfra.bind(
  'service',
  service({
    command: ['node', 'server.js'],
    cwd: fileURLToPath(new URL('./service', import.meta.url)),
    env: { PORT: '{port}' },
    ready: { type: 'tcp' },
  }),
);
```

A service can depend on other resources. For example, passing `ref(db, 'url')` as an API's `DATABASE_URL` tells Tinfra to start the database first. A test can request just the API or also request `db` to check what the API stored.

<p align="center">
  <img src=".github/assets/resources.svg" width="490" alt="TypeScript tests request bindings through Tinfra. Tinfra starts and stops local services and containers, including database servers. External services keep their own lifecycle.">
</p>

By default, tests share managed services until the run ends. Tinfra releases them in reverse dependency order, even after a test fails. For an existing server, `external({ url })` exposes the address without starting, stopping or resetting the server.

## Isolated databases with Vitest

A test that inserts a user can change the result of another test that counts users. With `isolate: 'test'`, Tinfra migrates a template once and gives each test a private copy on the same PostgreSQL server. Each copy includes the schema and any rows created by the migrations.

The [database example](examples/database/) uses this `tinfra.config.ts` with [its migration](examples/database/migrate.ts) and [typed schema](examples/database/schema.ts):

```ts
import { fileURLToPath } from 'node:url';
import { docker, postgres, tinfra } from 'tinfra';
import { schema } from './schema';

const migration = fileURLToPath(new URL('./migrate.ts', import.meta.url));

export default tinfra
  .use(docker())
  .bind('db', postgres({ migrate: [process.execPath, migration] }), {
    schema,
    isolate: 'test',
    keep: 'on-failure',
  });
```

The migration creates an empty `users` table. These two tests from [isolation.test.ts](examples/database/isolation.test.ts) request the same binding, `db`, but only the first sees the row it inserts.

```ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('writes to its own database', async ({ db }) => {
  const ana = await db.client.insert('users', { id: 1, name: 'Ana' });
  expect(ana.created_at).toBeInstanceOf(Date);
  expect(await db.client.count('users')).toBe(1);
});

test('does not see the rows of another test', async ({ db }) => {
  expect(await db.client.count('users')).toBe(0);
});
```

With `keep: 'on-failure'`, Tinfra prints the failed test's database URL and waits in an interactive terminal so you can inspect it before the session ends.

To run the full example, clone the repository and use Node.js 24, Bun 1.5.0 and a running Docker daemon. The script removes `examples/database/.tinfra` when it finishes.

```sh
git clone https://github.com/Luqueee/tinfra.git
cd tinfra
bun install --frozen-lockfile
bun run example:database
```

For an existing project, see [PostgreSQL isolation with Vitest](https://luqueee.dev/docs/tinfra/recipes/parallel-postgres-vitest/). A managed service that depends on the isolated database also gets a separate instance for each test.

## Examples

- **REST APIs.** [Call an existing service](https://luqueee.dev/docs/tinfra/recipes/existing-rest-api/) or [validate responses against an HTTP contract](examples/http/).
- **HTTP retries.** In [Go checkout](examples/go-checkout/), a proxy drops the reply after Billing saves an invoice. The test retries the request and checks that PostgreSQL contains exactly one invoice and one order. To inject faults without a custom proxy, try the [preview `network()` API](https://luqueee.dev/docs/tinfra/guides/network-failures/).
- **Microservices.** [Start a Go pricing service and a Node.js shop](https://luqueee.dev/docs/tinfra/recipes/polyglot-services/) and check the total returned by the shop.
- **Containers.** [Give each test a private Redis server](examples/cache/) or [start a Docker Compose stack](examples/compose/) for the run.

The [example catalog](examples/README.md) lists commands and prerequisites. From a checkout with the dependencies installed, `bun run example:node-test` and `bun run example:http` both work without Docker.

## Documentation

- Check [requirements](https://luqueee.dev/docs/tinfra/requirements/), [run your first test](https://luqueee.dev/docs/tinfra/first-test/) and learn [how Tinfra manages dependencies](https://luqueee.dev/docs/tinfra/concepts/).
- [Manage resources](https://luqueee.dev/docs/tinfra/guides/resources/), [generate typed clients from OpenAPI](https://luqueee.dev/docs/tinfra/guides/generation/) or [test a site in a browser](https://luqueee.dev/docs/tinfra/guides/browser/).
- Look up the [TypeScript API](https://luqueee.dev/docs/tinfra/reference/api/), [CLI options](https://luqueee.dev/docs/tinfra/reference/cli/) or [troubleshooting guide](https://luqueee.dev/docs/tinfra/guides/troubleshooting/).
- For coding agents, use the [setup guide](https://luqueee.dev/docs/tinfra/ai-agents/) and [Markdown index](https://luqueee.dev/docs/tinfra/llms.txt).

## Contributing

The [contributor guide](CONTRIBUTING.md) covers local setup, verification, engineering policies and the review process.

## License

[MIT](LICENSE) © 2026 Adrià Cabrera
