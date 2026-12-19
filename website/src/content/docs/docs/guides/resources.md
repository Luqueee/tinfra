---
title: Manage resources for a test
description: Bind local services, Docker containers and Compose stacks to Tinfra tests, with explicit ownership, readiness and cleanup.
---

Bind the infrastructure your test needs, then request its names in the test. Tinfra starts dependencies in order and releases owned resources after use; declaring a project does not start infrastructure. Choose a managed resource when Tinfra should own its lifecycle, or borrow an existing endpoint when it should not. For database and cache isolation, see [storage resources](/docs/guides/storage/).

## Containers and services

Install Docker and make sure its daemon is available. Register `docker()` before binding a container resource:

```ts
// tinfra.config.ts
import { tinfra, ref, service, docker, postgres } from 'tinfra';

export default tinfra
  .use(docker())
  .bind('db', postgres({ image: 'postgres:17' }))
  .bind('api', ({ db }) =>
    service({
      command: ['node', 'server.js'],
      env: { DATABASE_URL: ref(db, 'url'), PORT: '{port}' },
      ready: { type: 'http', path: '/health', timeoutMs: 30_000 },
    }),
  );
```

Provide `server.js` and make sure it listens on `PORT` and returns a 2xx response from `/health`. `ref` establishes the dependency and resolves the output at startup; it is not the literal URL. A service can instead announce `TINFRA_READY http://127.0.0.1:<port>` on stdout, or use a fixed `port`. For a worker without a listening port use `ready: { type: 'started' }`, which has no `url` output. Commands are argument arrays, not shell commands. `cwd` and `env` configure the process; Tinfra stops its process group during cleanup.

```ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
test('API is ready', { needs: ['api'] }, async ({ api }) => {
  expect((await fetch(`${api.url}/health`)).ok).toBe(true);
});
```

Run `tinfra test` with Vitest configured for the project. The test fetches the service's health endpoint after readiness; a failed assertion means the endpoint did not return a successful HTTP response.

For an image without a built-in resource, use `container`:

```ts
import { container, tinfra, docker } from 'tinfra';

export default tinfra.use(docker()).bind(
  'cache',
  container({
    image: 'redis:7',
    port: 6379,
    ready: { type: 'exec', command: ['redis-cli', 'ping'] },
    expose: { url: ({ host, port }) => `redis://${host}:${port}` },
  }),
);
```

Alternatively specify `build: { context: '.', dockerfile: 'Dockerfile', target: 'runtime', args: {} }` instead of `image`. Outputs include `host`, `port`, `address`, and any `expose` outputs. Published ports are random by default; a fixed `hostPort` can collide between sessions. Common built-in resource overrides include `image`, `pull`, `port`, `hostPort`, `env`, `command`, and `ready.timeoutMs`.

A container that must reach the host or listen on a fixed host port takes `network: 'host'`. Nothing is published then: `port` is the port the container listens on at `127.0.0.1`, so `host`, `port`, `address`, `expose` and the readiness probes keep working, and `hostPort` is rejected. It needs a Linux Docker engine (on Docker Desktop the host is a virtual machine), and concurrent sessions collide on any fixed port the container listens on.

```ts
container({
  image: 'nginx:stable-alpine',
  network: 'host',
  port: 80,
  env: { PROXY_PORT: '18081' },
  binds: { './proxy.conf': '/etc/nginx/templates/default.conf.template:ro' },
  capDrop: ['ALL'],
  capAdd: ['NET_BIND_SERVICE'],
  volumes: ['/var/cache/nginx'],
  stopTimeout: 30,
});
```

`binds` maps host files or directories to absolute container paths, with `:ro` for read-only; a relative host path is resolved against the working directory and a host path that does not exist fails before the container is created. `volumes` gives container paths an anonymous volume that is deleted with the container. `capAdd` and `capDrop` take capability names without `CAP_` (`SYS_ADMIN`, `ALL`); `stopTimeout` is the seconds between SIGTERM and kill. A container that runs once and exits is not a resource with outputs; keep it as a `job()`.

`docker()` uses the Docker CLI by default. `docker({ via: 'api', connection: { socketPath: '/var/run/docker.sock' } })` uses the Engine API; without a connection it honors `DOCKER_HOST` or the default socket. `testcontainers()` is another container engine, loaded when first used and requiring the Testcontainers package. Docker's default reaper removes its containers if the process dies; `docker({ reaper: false })` disables crash cleanup when the socket cannot be mounted. Clean exits still release containers. See the [container example](https://github.com/Luqueee/tinfra/tree/main/examples/containers).

## Existing infrastructure and values

`external({ url: '...' })` borrows outputs: Tinfra does not start, check, reset, or stop that infrastructure. Do not log URLs containing credentials. Use a disposable environment for tests that mutate shared infrastructure.

```ts
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { external, tinfra } from 'tinfra';

export default tinfra
  .bind('db', external({ url: process.env.DATABASE_URL ?? '' }))
  .value('scratch', () => mkdtemp(join(tmpdir(), 'tinfra-')), {
    scope: 'test',
    dispose: (dir) => rm(dir, { recursive: true, force: true }),
  })
  .value('settings', () => ({ mode: 'test' }), { scope: 'session' });
```

A test-scoped value is created and disposed per test; a session-scoped value is shared within the worker session. Values can declare dependencies through `needs`. See [values and borrowed resources](https://github.com/Luqueee/tinfra/tree/main/examples/object).

## Docker Compose

Use an existing Compose file when the stack itself is the source of truth:

```ts
import { tinfra, compose } from 'tinfra';

export default tinfra.use(compose('./compose.yaml', { name: 'stack' }));
```

Place `compose.yaml` beside the configuration, then request the service bindings your tests need. Each Compose service becomes a binding with `host` and, for published ports, `port` and `port<container>` outputs. Tinfra invokes real `docker compose up --wait` using an isolated project name and random host ports, then `down -v` on cleanup. Docker and the Compose plugin must be installed. `tinfra generate` writes service types; with the explicit name above the output is `.tinfra/stack/infra.ts`. `tinfra compose <name> <files...> --check` checks the generated output without writing it. A Compose health check is useful when merely starting a container does not mean its application is ready. See the [complete Compose example](https://github.com/Luqueee/tinfra/tree/main/examples/compose).

## Isolation and cleanup

Ordinary owned resources are session-lived, so their state is shared unless configured otherwise. For supported databases, bind with `isolate: 'test'` or `isolate: 'suite'` to copy a migrated template per test or test file; `keep: 'on-failure'` retains failed copies for diagnosis. For supported container resources, `fresh: 'test'` or `fresh: 'suite'` starts a fresh resource instead. See [Storage](/docs/guides/storage/) for the database and cache workflows.

Tinfra releases resources in reverse dependency order even after errors or cancellation. If readiness times out, check the command, container logs, health path, image availability and Docker access; increase the readiness timeout only when the application really needs longer. A fixed port may already be occupied. Crash cleanup depends on the selected runtime, and borrowed infrastructure is never cleaned up by Tinfra. Do not treat a shared external database as isolated simply because it is bound to a project.
