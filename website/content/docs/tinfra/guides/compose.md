---
title: 'Run Docker Compose services from tests'
description: 'Start the services of a Compose file for a test session, read their random ports and remove them afterwards.'
group: Guides
order: 75
seoTitle: 'Manage Docker Compose services from TypeScript tests | Tinfra'
---

`compose()` reads your Compose file and makes each service a binding. The file stays yours; the running stack belongs to the test run. `tinfra test` starts it with `docker compose up --wait` under its own project name, publishes random host ports and removes it with `down -v`, volumes included.

## Before you start

- Docker with the Compose plugin.
- `"type": "module"` in `package.json`.

```sh title="Terminal"
npm install --save-dev tinfra @tinfra/cli vitest@5
```

## Declare the stack

```yaml title="compose.yaml"
services:
  cache:
    image: redis:7
    ports: ['6379:6379']
    healthcheck:
      test: ['CMD', 'redis-cli', 'ping']
      interval: 1s
      retries: 20
```

The config imports a type that describes your stack. Generate it first; the command reads service names and ports from the YAML and does not start Docker. Add `--check` to compare without writing.

```sh title="Terminal"
npx tinfra compose stack compose.yaml
```

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { compose } from 'tinfra/resources';
import type { Infra } from './.tinfra/stack/infra';

export default tinfra.include(compose<Infra>('./compose.yaml', { name: 'stack' }));
```

## Test a session in Redis

Use the host and port that Compose assigned to `cache`, not `localhost:6379`. The healthcheck already covers `PING`, so the test can go further: it stores a session, reads the user back, deletes the key and checks that it is gone, the operations behind signing in and out.

```ts title="stack.test.ts"
import { drivers } from 'tinfra/adapters';
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('a session can be revoked', async ({ cache }) => {
  const url = `redis://${cache.host}:${cache.port}`;
  await using sessions = await drivers.keyValueClient(drivers.redis, { url });

  await sessions.set('session:abc', 'user:42');
  expect(await sessions.get('session:abc')).toBe('user:42');

  await sessions.delete('session:abc');
  expect(await sessions.get('session:abc')).toBeUndefined();
});
```

`await using` closes the client, which the test opened, even if an assertion fails. The stack is Tinfra's to remove, at the end of the run.

The test talks to Redis directly. A pass shows that the published address works and that Redis stores and deletes the key, not that your application revokes sessions correctly.

```sh title="Terminal"
npx tinfra test
```

## Readiness and ports

A service is ready when its healthcheck passes. Without one, Tinfra checks its published ports over TCP, which can succeed before the program is able to answer, so add a healthcheck when that matters. A pinned host port such as `5432:5432` is replaced with a random one, so two sessions do not collide. Each binding has `host`, `port` for the first published port and `port<container>` for each one.

## Cleanup

Tinfra removes the stack with `docker compose down -v` when the run ends. If the test process is killed, a small container (`testcontainers/ryuk`) removes the services and their network within seconds. Tinfra starts it with the first stack and mounts the Docker socket in it. Where that isn't possible, such as with a remote Docker daemon or a `.env` that sets another `DOCKER_HOST`, the stack still starts and a warning says that a killed run can leave containers behind. Find their project with `docker compose ls --all --filter name=tinfra-`, check that no test run is using it, and remove it with `docker compose -p <project> down -v`. If the `.env` or the options of the Compose file set `DOCKER_HOST`, `DOCKER_CONTEXT` or `DOCKER_CONFIG`, run both commands with the same values.

## Supported keys

The supported service keys are `image`, `ports`, `environment`, `depends_on`, `healthcheck`, `command` and `labels`. Tinfra does not silently ignore the rest: anything else is an error that names the service and key, including `build` without an image, `profiles`, `extends`, `network_mode: host`, `privileged`, host bind mounts, `secrets` and `configs`.

The [repository example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/compose) adds a worker that depends on Redis. If Redis is all you need, [bind it directly](/guides/cache) to get `cache.client` without a Compose file.
