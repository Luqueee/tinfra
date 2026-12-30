# Writing examples

Use these calibrations to judge voice, detail and shape. They are not page templates: each recommendation takes the structure its subject needs.

Every topic shows a weak draft, an overproduced draft, a publishable recommendation and the reasons behind it. Only the recommendations are meant to be reused, and only after you check their facts against the current public API, tests and examples.

The voice is the same throughout:

- "You" makes choices. Tinfra is the subject when behavior is described.
- A concept is explained once, before the code that depends on it.
- Steps follow the order in which you run them.
- Limits are stated next to the feature they limit.

## 1. Introduction

### Weak

> Tinfra is a testing tool. It helps you test things. You can use it with databases and services.

### Overproduced

> Supercharge your testing with Tinfra, the all-in-one platform that seamlessly orchestrates your entire stack so you can ship with total confidence.

### Recommended

> Tinfra is an open-source toolkit for writing integration tests in TypeScript. You declare services and databases in `tinfra.config.ts`. When a test requests a managed service, Tinfra starts it, waits for it to become ready and releases it when its scope ends.
>
> The tests run in Vitest, `node:test` or `bun:test`. Container resources need Docker; a service that runs as a host process does not.

### Why

The first paragraph gives the model: declare, request, release. The second answers two questions that decide whether to read on, the runner and the Docker requirement. "All-in-one" and "confidence" name nothing you can check.

## 2. Installation

### Weak

> Install the package and you are good to go.

### Overproduced

> Getting started is a breeze. With one simple command, you unlock the full power of Tinfra in seconds.

### Recommended

For this Vitest project, use Node.js 24 and set `"type": "module"` in `package.json`. Install the test dependencies from the project root:

```sh
npm install --save-dev tinfra @tinfra/cli vitest@5
```

If you use `node:test`, omit Vitest and run your project with `npx tinfra test --runner=node:test`.

If you declare a container, database or cache resource, check that `docker info` succeeds before you continue.

### Why

Prerequisites come before the command, and the two conditions after it are the ones that change what you install or check. There is no success message to show because the reader does not need one to continue.

## 3. First test

### Weak

> Create a config and a test, then run it. It should work.

### Overproduced

> In this exciting walkthrough, you will write your very first blazing-fast test and watch the magic happen before your eyes.

### Recommended

With Node.js 24 and npm registry access, run the following command in a directory without a `tinfra-demo` folder. The demo starts a local HTTP server and does not require Docker.

```sh
npx tinfra create demo
```

The command creates `tinfra-demo`, installs its dependencies and runs the following test against the server declared in `tinfra.config.ts`:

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

Tinfra reads the `service` parameter before running the callback and starts the server on an available port. The test passes when the server returns the expected status and greeting.

To see a failure, change the expected greeting, then run `npm test` inside `tinfra-demo`.

### Why

One command produces a working state, and the code shows the only idea the reader needs now: destructuring a binding requests it. Breaking the assertion proves the test reaches the server without adding a second concept.

## 4. PostgreSQL

### Weak

> Tinfra supports Postgres. Add it to your config and query it in tests.

### Overproduced

> Say goodbye to flaky database tests forever! Tinfra provides robust, production-grade PostgreSQL environments with zero hassle.

### Recommended

`postgres()` describes a PostgreSQL server that runs in Docker. This configuration uses the `migrate.ts` file from the [PostgreSQL recipe](/recipes/parallel-postgres-vitest/). Tinfra supplies `DATABASE_URL` when it runs the migration.

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { postgres } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

const migrate = [process.execPath, fileURLToPath(new URL('./migrate.ts', import.meta.url))];

export default tinfra.use(docker()).bind('db', postgres({ image: 'postgres:17', migrate }));
```

By default, declaring a migration does not run it on the shared server at startup. Set `migrateOn: 'start'` if your application needs the tables there. The test below checks only the format of `db.url`; it does not query the database.

```ts title="db.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('exposes a PostgreSQL connection string', ({ db }) => {
  expect(db.url).toMatch(/^postgres:\/\//);
});
```

Tinfra can also give you a typed `db.client` once you pass a schema to the binding. Generate the schema with `npx tinfra introspect db`.

### Why

The migration default matters to a reader expecting a populated server. The URL assertion establishes a narrower fact than a database query would.

## 5. Redis

### Weak

> Redis is also supported. There is a client with the usual methods.

### Overproduced

> Lightning-fast caching tests, powered by a delightful, fully typed client that just works across every Redis-compatible engine.

### Recommended

Add `store: true` to get a typed key-value client, and `fresh: 'test'` to start a new server for each test.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { redis } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind('cache', redis(), { store: true, fresh: 'test' });
```

```ts title="session.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('reads the session it stored', async ({ cache }) => {
  await cache.client.set('session:1', 'ana', { ttlSeconds: 60 });
  expect(await cache.client.get('session:1')).toBe('ana');
});
```

The assertion checks the stored value. It does not establish when the key expires. Starting a fresh server adds a container start to each test. If you share a server instead, use distinct keys for tests that can run together.

### Why

The two options are the whole lesson, so they lead. The cost of `fresh` and the obligation you take on without it are stated together, which lets you choose.

## 6. Docker

### Weak

> You can run any Docker image with `container()`.

### Overproduced

> Harness the limitless power of containers. If it runs in Docker, Tinfra runs it, effortlessly and elegantly.

### Recommended

Use `container()` for a dependency that has no dedicated resource such as `postgres()` or `redis()`. You give it an image, the port inside the container, a readiness check and the outputs your tests need.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { container } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind(
  'web',
  container({
    image: 'nginx:stable-alpine',
    port: 80,
    ready: { type: 'http', path: '/' },
    expose: { url: ({ host, port }) => `http://${host}:${port}` },
  }),
);
```

`web.url` uses the host port that Docker assigned, so do not assume it is 80. Readiness is separate from container start: the test runs only after `GET /` succeeds.

`docker()` uses the `docker` command. Pass `docker({ via: 'api' })` to talk to the Docker Engine API instead.

### Why

It opens with when to choose this API, which a reader comparing resources needs first. The note on ports prevents the likely mistake. The transport option is last because most readers never change it.

## 7. External services

### Weak

> If you already have a server, use `external()`.

### Overproduced

> Effortlessly bridge your local tests with any cloud service, unlocking seamless hybrid workflows at enterprise scale.

### Recommended

If the inventory API is already running, set `INVENTORY_URL` to its address before loading the project. `external()` exposes that address to the tests.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';

const url = process.env.INVENTORY_URL;
if (!url) throw new Error('Set INVENTORY_URL');

export default tinfra.bind('inventory', external({ url }));
```

Tinfra does not start or stop the API, verify its availability or reset its data. The test discovers an unreachable address when it sends a request.

An external resource cannot supply a private copy. If your tests write to a shared API, give their records distinct identifiers and remove them after each test.

### Why

The explanation separates a missing environment variable from an unreachable service. It also names who owns the data after the test ends.

## 8. Resource lifecycle

### Weak

> Tinfra cleans up everything automatically.

### Overproduced

> Sit back and relax while Tinfra intelligently manages the complete lifecycle of every resource, guaranteeing a pristine environment every time.

### Recommended

A binding has a scope that sets how long its instance lives. Resources are shared by the run unless you set `fresh` or `isolate`. For an object your tests create themselves, `value` takes the scope and the cleanup function:

```ts title="tinfra.config.ts"
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tinfra } from 'tinfra';

export default tinfra.value('workdir', () => mkdtemp(join(tmpdir(), 'export-')), {
  scope: 'test',
  dispose: (path) => rm(path, { recursive: true, force: true }),
});
```

| Scope     | One instance per | Typical use                          |
| --------- | ---------------- | ------------------------------------ |
| `session` | Run              | A server or a read-only client       |
| `suite`   | Test file        | Data shared by the tests in one file |
| `test`    | Test             | Anything a test changes              |

When a scope closes, Tinfra releases what it acquired in reverse dependency order. Cleanup never applies to `external()` resources.

The default Docker reaper can remove containers after an abrupt exit. It cannot run a JavaScript `dispose` callback after the process has been killed.

### Why

The table carries the comparison, so the prose does not repeat it. "Everything automatically" is wrong in two places, external resources and killed processes, and both are named.

## 9. Database isolation

### Weak

> Each test gets a clean database so tests don't interfere.

### Overproduced

> Our ingenious isolation engine delivers bulletproof, instantaneous database cloning for absolute peace of mind.

### Recommended

With Docker running, use the migration from the [PostgreSQL recipe](/recipes/parallel-postgres-vitest/). Tinfra runs it on a template database and copies that database for each test on the same server:

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { postgres } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

const migrate = [process.execPath, fileURLToPath(new URL('./migrate.ts', import.meta.url))];

export default tinfra
  .use(docker())
  .bind('db', postgres({ migrate }), { isolate: 'test', keep: 'on-failure' });
```

With `'test'`, a row inserted by one test is never visible to another. With `'suite'`, tests in a file share a copy, so order and leftover rows matter again. Services that depend on `db` start in the same scope, which keeps them connected to the right copy and adds their startup time to it.

`keep: 'on-failure'` preserves the copy of a failed test and reports where it is, so you can query the rows that caused the failure.

Isolation separates database state only. Tests can still collide through a shared cache, bucket or external API.

### Why

Both values are explained by what a test can observe, not by how copying works. The service restart is a real cost that would otherwise surprise you. The last paragraph stops the reader from assuming more than `isolate` provides.

## 10. Parallel tests

### Weak

> Tests can run in parallel without problems.

### Overproduced

> Unleash massive parallelism and slash your CI times dramatically while maintaining rock-solid reliability.

### Recommended

Vitest runs test files in parallel by default. Files that share one database can then insert the same primary key or count each other's rows.

Start with the configuration in the [parallel PostgreSQL recipe](/recipes/parallel-postgres-vitest/). It binds the generated schema to `db` and sets `isolate: 'test'`, so tests in both files can insert ID `1`:

```ts title="ana.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('stores Ana as user 1', async ({ db }) => {
  await db.client.insert('users', { id: 1, name: 'Ana' });
  expect(await db.client.count('users')).toBe(1);
});
```

Put the second test in `bea.test.ts`, with `'Bea'` as the name, and run `npx tinfra test`.

Before you add parallelism, look for state that `isolate` does not cover: fixed ports, shared files, cache keys and external accounts. Running tests in parallel does not by itself make a run faster, because every isolated copy takes time to create.

### Why

The failure is stated before the fix, in terms you will recognize. One file is shown because the second differs by a name. There is no speed claim, since none was measured. The schema requirement is stated before the code that would fail without it.

## 11. HTTP retries

### Weak

> Test your retries by making the network fail.

### Overproduced

> Tinfra's powerful built-in chaos engineering magically simulates real-world failures so your app becomes truly unbreakable.

### Recommended

A retry can duplicate an invoice if Billing saved it before the connection failed. In `examples/go-checkout/tinfra.config.ts`, the test project overrides the address Checkout uses for Billing. This excerpt routes requests through the example's Go proxy:

```ts title="tinfra.config.ts"
export const lostReply = t.with({
  checkout: ({ db, 'drop-reply': proxy }) => checkoutService(ref(db, 'url'), ref(proxy, 'url')),
});
```

The proxy forwards the request and drops the first successful reply. Checkout returns `502`, but the database already contains one invoice. When the client retries with the same idempotency key, the test compares the returned invoice ID with the stored one and checks that only one invoice and one order exist.

### Why

The service, the test setup and the proxy have separate responsibilities. Following one invoice across the failure makes the assertion meaningful without turning the explanation into a timeline.

## 12. API reference

### Weak

> `external(outputs)`: connects to external stuff.

### Overproduced

> The versatile `external` function is your gateway to integrating any pre-existing infrastructure into your workflow with ease.

### Recommended

#### `external(outputs)`

Describes infrastructure that Tinfra does not own.

```ts
import { external } from 'tinfra/resources';

const db = external({ url: 'postgres://localhost:5432/shop' });
```

| Parameter | Type                     | Description                              |
| --------- | ------------------------ | ---------------------------------------- |
| `outputs` | `Record<string, string>` | Values exposed by the resource, by name. |

Returns a borrowed resource with the supplied outputs. The example exposes `url`; declaring it does not open a database connection.

Tinfra does not start, reset, remove or check the target. Outputs can hold secrets; do not log them.

### Why

A reference answers lookup questions in a fixed order: purpose, call, input, result, limits. It gives no scenario and no advice beyond the secret warning, which affects how you handle the values.

## 13. Troubleshooting

### Weak

> If something doesn't work, check your configuration and try again.

### Overproduced

> Don't panic! Even the best developers hit bumps in the road. Let's troubleshoot this together, step by step.

### Recommended

#### A resource was not ready in time

A readiness timeout means the configured check did not pass before the deadline. Inspect the last attempt in the error message before increasing the timeout.

| Last attempt             | Check                                                                     |
| ------------------------ | ------------------------------------------------------------------------- |
| A refused TCP connection | Check that the program listens on the port passed with `PORT: '{port}'`.  |
| An HTTP status           | Check the response from `ready.path` once the program can serve requests. |

If the program is healthy but slow to start, for example because `go run` compiles first, raise `ready.timeoutMs`. A longer timeout does not fix a wrong port or route. Rerun the same test and confirm it reaches the first request.

### Why

The heading matches what you searched for, and the table maps what you see to what to inspect. Raising the timeout is limited to the one case where it helps.

## 14. Comparison with other tools

### Weak

> Tinfra is better than Testcontainers because it has more features.

### Overproduced

> While others force you to wrestle with boilerplate, Tinfra is the next-generation solution that leaves legacy tools in the dust.

### Recommended

Testcontainers for Node.js and Tinfra overlap on containers. The difference is what you want the library to manage.

If your setup already starts containers from code and passes their addresses to the tests, the [Testcontainers modules](https://node.testcontainers.org/) may cover everything you need.

Choose Tinfra when a test also depends on host processes or running systems, and you want them declared together and requested by name. Tinfra can use Testcontainers as its container engine with `testcontainers()`, so the two are not exclusive.

### Why

Each choice has a concrete condition, including the one where you should not adopt Tinfra. The comparison avoids quoting the other library's feature list, which goes stale; a full comparison page states which release its facts refer to.
