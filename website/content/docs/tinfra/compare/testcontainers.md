---
title: 'Tinfra and Testcontainers for Node.js'
description: 'Compare what each manages and decide which fits your integration tests.'
group: Compare
order: 300
seoTitle: 'Tinfra vs Testcontainers for Node.js | Tinfra'
---

With Testcontainers for Node.js, your code starts a container and passes its connection details to the application or test. In a Tinfra project, you describe how containers, host processes and external systems depend on each other. Tests request those resources by name.

The two libraries can work together. Use `testcontainers()` to let Testcontainers manage the containers in a Tinfra project. This comparison refers to Testcontainers for Node.js 12.2.4 and its [documentation](https://node.testcontainers.org/).

|                                | Testcontainers for Node.js                                                                                        | Tinfra                                                                  |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Starts containers              | Yes, with many ready-made modules                                                                                 | Yes: PostgreSQL, MySQL, MongoDB, Redis, Valkey, Dragonfly and any image |
| Starts host processes          | No                                                                                                                | `service()`                                                             |
| Node.js                        | 22.22 or newer                                                                                                    | 24, or 26 or newer                                                      |
| Container runtimes             | Docker; [Podman and others](https://node.testcontainers.org/supported-container-runtimes/) with configuration     | `docker()`, `testcontainers()`                                          |
| Test runner                    | Any; you write setup, often in Vitest [`globalSetup`](https://vitest.dev/config/globalsetup)                      | Adapters for Vitest, `node:test`, `bun:test`                            |
| Database isolation             | PostgreSQL [snapshot and restore](https://node.testcontainers.org/modules/postgresql/), or one container per test | A copy per test with `isolate`                                          |
| Cleanup after a killed process | Ryuk                                                                                                              | Ryuk, with `docker()`                                                   |
| Typed clients                  | No; use your driver                                                                                               | Contracts and database clients                                          |
| Network faults                 | [Toxiproxy module](https://node.testcontainers.org/modules/toxiproxy/)                                            | `network()` (preview), HTTP only                                        |

## The same database, two ways

This test starts PostgreSQL with Testcontainers, connects through `pg` and checks a query result. Start Docker and run the example in an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev vitest@5 @testcontainers/postgresql pg @types/pg
```

```ts title="testcontainers.test.ts"
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import { expect, test } from 'vitest';

test('queries PostgreSQL', async () => {
  await using container = await new PostgreSqlContainer('postgres:17').start();
  const client = new pg.Client({ connectionString: container.getConnectionUri() });
  await client.connect();
  try {
    expect((await client.query('select 1 as n')).rows).toEqual([{ n: 1 }]);
  } finally {
    await client.end();
  }
}, 120_000);
```

```sh title="Terminal"
npx vitest run testcontainers.test.ts
```

Here the container belongs to one test. The client closes in `finally`, and `await using` disposes of the container when the test finishes.

The [Tinfra PostgreSQL recipe](/docs/tinfra/recipes/parallel-postgres-vitest) uses a different boundary. It takes more configuration up front, but tests share one server and receive separate copies of the migrated database without writing setup code in each test.

## When to choose Testcontainers

Testcontainers is a good fit when you only need one or two containers or rely on a module Tinfra doesn't provide. It also supports use cases such as snapshots and TCP-level faults. Consider it if you need Node.js 22 or want to use Testcontainers libraries in other languages.

## When to choose Tinfra

Choose Tinfra when a test needs to start an application from source, connect it to a private database and inspect the resulting data through a typed client. Services that depend on the database use the copy assigned to that test.

Tinfra is a younger, experimental project. Its resource model adds concepts to learn, and the API can still change before the first stable release.
