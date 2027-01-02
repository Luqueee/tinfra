---
title: Run your first test
description: Run a test against a local HTTP server, change the expected response and use the same setup with your own service.
group: Get started
order: 20
---

## Before you start

The demo uses Node.js 24 with npm and requires access to the npm registry. The server runs locally, so you don't need Docker or an account.

## Create the demo

Run `create demo` from the directory where you want Tinfra to create `tinfra-demo`. The command installs the project's dependencies and runs its HTTP test with `node:test`.

```sh title="Terminal"
npx tinfra create demo
```

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
✔ greets over HTTP (24.547518ms)
ℹ tests 1
…
ℹ pass 1
ℹ fail 0
…
[success] Demo ready in tinfra-demo. Run cd tinfra-demo && npm test to try it again.
```

> If `tinfra-demo` already exists, the command stops with `Cannot create demo: … already exists; nothing was overwritten`. Run it from another directory to keep the existing project intact.

## Read the three files

The `service` binding in `tinfra.config.ts` gives the server and the test a common address. With `listen: { env: 'PORT' }`, Tinfra chooses a free port and passes its number to `service/server.js` in `PORT`.

Once the server accepts a TCP connection, `greeting.test.ts` can send its request to `service.url`. The name `service` in the test callback matches the name in the configuration. You can inspect all three files in the walkthrough.

[tinfra-demo:hello]

## Make the test fail

A successful readiness check tells you the server is listening. It doesn't tell you whether the server returns the right greeting.

In `tinfra-demo/greeting.test.ts`, change the expected string from `'Hello, Tinfra!'` to `'Hello, world!'` without changing the server. From the directory where you created the demo, run:

```sh title="Terminal"
cd tinfra-demo
npm test
```

`npm test` runs `tinfra test --runner=node:test`. The server becomes ready and the request succeeds, but the response body no longer matches the assertion. The command exits with status 1:

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
✖ greets over HTTP (26.677936ms)
…
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected

  + 'Hello, Tinfra!'
  - 'Hello, world!'
…
[error] node --test failed with exit code 1
```

Restore `'Hello, Tinfra!'` and run `npm test` again from `tinfra-demo`. You should see `pass 1`. The project's test script uses `tinfra test`, which shares one server between all the test files that ask for it.

## Test a service of your own

Switch from `tinfra-demo` to your own project. The commands below assume that `api/` is a directory inside the project, its dependencies are installed and its `start` script runs a server that reads `PORT`.

Install Tinfra in the package that will contain the test and `tinfra.config.ts`. This example uses ES modules (`"type": "module"` in `package.json`). If your application uses CommonJS, keep the tests in a separate ESM package rather than changing how Node loads the application's `.js` files. Adjust the path to `api/` relative to that package.

```sh title="Terminal"
npm install --save-dev tinfra
```

The `add` command inspects the files in `api/` without executing your code. It normally asks for confirmation before writing the project file. Use `--yes` to accept a service it can identify with confidence:

```sh title="Terminal"
npx tinfra add api --yes
```

```text title="Output"
[info] api  service  (starts via npm run start (package.json))
[info]   process: npm run start (package.json)
[info]   port: Tinfra's free port goes in PORT
[info] Files to write: tinfra.config.ts
[success] Declared "api" in …/tinfra.config.ts. Try: tinfra test --only=api
```

Check that the output identifies `api` as a service and lists the expected start command and port. A package with a `main` entry and no recognized server dependency can be classified as a library even if it has a `start` script. In that case, `add` leaves the files unchanged. You can declare the service in `tinfra.config.ts` using the demo's configuration as a guide.

`add` doesn't write tests. Save `api.test.ts` next to `tinfra.config.ts`. This example expects a `200` response at the root URL. Adjust the request path and expected status to match your API.

```ts title="api.test.ts"
import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from './tinfra.config.ts';

const test = t.test(nodeTest);
test('api answers', async ({ api }) => {
  const response = await fetch(api.url);
  assert.equal(response.status, 200);
});
```

Run the test from the directory containing `tinfra.config.ts`:

```sh title="Terminal"
npx tinfra test --runner=node:test api.test.ts
```

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
✔ api answers (10.360965ms)
ℹ tests 1
…
ℹ pass 1
ℹ fail 0
```

> For Vitest, install `@tinfra/cli` and `vitest@5` as development dependencies. Import `vitest` from `tinfra/vitest`, pass it to `t.test` instead of `nodeTest` and omit `--runner`. Without a local `@tinfra/cli`, the command can fail with [`Cannot find package 'vitest'`](/guides/troubleshooting#cannot-find-package-vitest).

## Optional: run the repository examples

The [example projects](/examples/catalog) use the code in the repository. You'll need Git and Bun 1.5.0 in addition to Node.js. A fresh clone follows `main`, which may differ from the release installed from npm.

```sh title="Terminal"
git clone https://github.com/tinfra-dev/tinfra.git
cd tinfra
bun install --frozen-lockfile
bun run example:http
```

The last command builds the checkout, then runs two tests against a users service:

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
…
 Test Files  1 passed (1)
      Tests  2 passed (2)
```

To check more than the status code, [validate responses against a contract](/guides/http-contracts#make-a-first-typed-call). For services that depend on a database, see [how Tinfra manages resources](/concepts) and [how to isolate PostgreSQL tests](/recipes/parallel-postgres-vitest).
