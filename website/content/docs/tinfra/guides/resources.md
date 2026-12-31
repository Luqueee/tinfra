---
title: Manage resources
seoTitle: 'Start services and containers for integration tests | Tinfra'
description: Open one resource from a script, start services and containers with Compose or borrow ones that already run.
group: Guides
order: 70
---

Bind what a test needs, then destructure the names in the test callback. Tinfra starts dependencies first and releases what it started; anything you only point it at stays yours. Declaring a project starts nothing. For databases and caches, start with [Test a PostgreSQL or MySQL database](/guides/storage), [Test a MongoDB database](/guides/mongodb) or [Test a Redis-compatible cache](/guides/cache).

## Before you start

- Docker running, for `container`, `postgres` and Compose. `external`, `value` and `service` don't need it.
- A project with `"type": "module"` in `package.json`.

```sh title="Terminal"
npm install -D tinfra @tinfra/cli vitest@5
```

## Open one resource from a script

If you need just one resource, use `open` without a project or a test runner. For example, this script starts PostgreSQL with Docker and prints the database name without its password:

```ts title="database.ts"
import { open } from 'tinfra';
import { docker } from 'tinfra/engines';
import { postgres } from 'tinfra/resources';

await using db = await open(postgres(), { plugins: [docker()] });
console.log(new URL(db.url).pathname);
```

Run `node database.ts`. It prints `/app` and removes the container when the script leaves the scope. `open` cannot resolve a `ref` to another resource. When one service needs another, bind them to a project and [start the project](/guides/runners#start-a-project-from-a-script).

## Start a service next to a database

Register `docker()` before you bind a container. `ref` passes the database URL to the service and also declares the dependency, so the service starts only after the database.

```ts title="tinfra.config.ts"
import { tinfra, ref } from 'tinfra';
import { service, postgres } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra
  .use(docker())
  .bind('db', postgres({ image: 'postgres:17' }))
  .bind('api', ({ db }) =>
    service({
      command: ['node', 'server.js'],
      env: { DATABASE_URL: ref(db, 'url'), PORT: '{port}' },
      ready: { type: 'http', path: '/health' },
    }),
  );
```

The service has to listen on `PORT` and answer `/health` with a 2xx status. This one also reports the name of the database it was given, without exposing the credentials in the URL:

```js title="server.js"
import { createServer } from 'node:http';

createServer((request, response) => {
  if (request.url === '/database') {
    return response.end(new URL(process.env.DATABASE_URL).pathname);
  }
  response.writeHead(request.url === '/health' ? 200 : 404).end();
}).listen(Number(process.env.PORT), '127.0.0.1');
```

```ts title="api.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
test('API gets the database of this run', async ({ api, db }) => {
  const response = await fetch(`${api.url}/database`);
  expect(await response.text()).toBe(new URL(db.url).pathname);
});
```

```sh title="Terminal"
npx tinfra test
```

```text title="Output"
[start] Starting resources
[success] Ready: db, api
…
 Test Files  1 passed (1)
      Tests  1 passed (1)
```

The assertion compares database names only, not hosts or ports, and `server.js` never connects. A pass shows that a database URL reached the service process, not that the service can query the database.

`command` is an argument array, not a shell command. `cwd` and `env` configure the process.

At the end of the run, Tinfra asks the service's process group to stop. On Unix, it sends `SIGTERM` and waits up to 10 seconds before forcing the remaining processes in that group to exit. If the [project's cleanup deadline](/guides/projects/#give-cleanup-more-time) comes first, Tinfra stops waiting. A process that leaves the group is no longer under Tinfra's control. For containers, set [`stopTimeoutMs`](/reference/container-options/#give-a-container-time-to-stop) instead.

Using `{port}` is one way to publish an address. Alternatively, a service can print `TINFRA_READY http://127.0.0.1:<port>` or declare a fixed `port`. A worker that listens on nothing takes `ready: { type: 'started' }` and has no `url` output.

By default, a service has 30 seconds to become ready. When the check fails, the run names the resource and the last response:

```text title="Output"
[start] Starting resources
[error] Resource api failed during ready
  caused by: "api" was not ready within 3000 ms (last: http /nope returned 404)
```

This run had `path: '/nope'` and `timeoutMs: 3000`. When you see this error, check the command, the health path and, for containers, the image and Docker access. Raise `ready.timeoutMs` only when the program needs longer.

## Run any image

For an image without a built-in resource, use `container`. PostgreSQL, MySQL, MongoDB, Redis, Valkey and Dragonfly have their own resources, with typed clients. With `container`, you describe the outputs yourself: `expose` builds them from the published address.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { container } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind(
  'web',
  container({
    image: 'nginx:alpine',
    port: 80,
    ready: { type: 'http', path: '/' },
    expose: { url: ({ host, port }) => `http://${host}:${port}` },
  }),
);
```

A test that destructures `web` reads `web.url`, `web.host`, `web.port` and `web.address`. The host port is random, so sessions can run side by side. For a program that runs once and exits, use `job()` rather than `container`.

[Container options](/reference/container-options) covers Dockerfile builds, host networking, mounts, capabilities and the Docker connection. The [containers example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/containers) shares one Postgres between a service and its tests.

## Borrow what already runs

`external` passes its values to the test and nothing more: you own that system, and Tinfra does not start, check, reset or stop it. A `value` is different. It is built in the test process, and Tinfra disposes of it when its scope ends.

```ts title="tinfra.config.ts"
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL to the database the tests use');

export default tinfra
  .bind('db', external({ url }))
  .value('scratch', () => mkdtemp(join(tmpdir(), 'tinfra-')), {
    scope: 'test',
    dispose: (dir) => rm(dir, { recursive: true, force: true }),
  })
  .value('settings', () => ({ mode: 'test' }), { scope: 'session' });
```

The scope sets the lifetime: a `test` value is created for each test, while a `session` value is built once per worker and shared by the tests in that worker. A value declares what it depends on with `needs`. Don't log URLs that carry credentials. Because nothing resets a borrowed system, point tests that write to it at a disposable environment. The [object example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/object) combines `external`, a service and values.

## Use a Compose file

If you already describe your dependencies in a Compose file, `compose` makes each of its services a binding, so you don't declare them twice. This needs the Docker Compose plugin.

```yaml title="compose.yaml"
services:
  cache:
    image: redis:7
    ports: ['6379:6379']
    healthcheck:
      test: ['CMD', 'redis-cli', 'ping']
      interval: 1s
      retries: 20
  worker:
    image: busybox:1.36
    command: sleep 3600
    depends_on:
      cache:
        condition: service_healthy
```

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { compose } from 'tinfra/resources';

export default tinfra.include(compose('./compose.yaml', { name: 'stack' }));
```

Generate the service types with the first command. The second checks that they are up to date without writing:

```sh title="Terminal"
npx tinfra compose stack compose.yaml
npx tinfra compose stack compose.yaml --check
```

Tinfra writes `.tinfra/stack/infra.ts`; `tinfra generate` writes it too. A test then asks for `cache` and reads `cache.host` and `cache.port`. A published port also appears as `port<container>`. The run uses `docker compose up --wait` with its own project name and random host ports, then `down -v`, so the stack and its volumes belong to that run. Add a health check for any service whose program needs time after its container starts. [Run Docker Compose services from tests](/guides/compose) has a complete test and the supported keys.

## Share or isolate state

By default, a resource lives for the whole session, so what one test writes, a later test can read. When tests need separate state, choose the option the resource supports: PostgreSQL and MySQL take `isolate`; container resources, MongoDB included, take `fresh`:

| Binding option                 | Scope of the copy                                     |
| ------------------------------ | ----------------------------------------------------- |
| `isolate: 'test'` or `'suite'` | A copy of the migrated database per test or test file |
| `fresh: 'test'` or `'suite'`   | A new container per test or test file                 |

Tinfra releases resources in reverse dependency order, including after errors and cancellation. It never cleans up borrowed systems, and binding a shared database to a project does not isolate it. A fixed port can also be taken already. What survives a killed process depends on the container engine; `docker()` removes its containers with a [reaper](/reference/container-options#docker-connection).
