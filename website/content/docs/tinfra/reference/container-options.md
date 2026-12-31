---
title: Container options
description: Configure container images, readiness checks, port mappings, host networking and stopTimeoutMs in Tinfra.
group: Reference
order: 520
---

`container(options)` from `tinfra/resources` declares a container resource. Tinfra starts the container for the session and removes it when the session ends. See [Manage resources](/guides/resources) for an example that connects a service to a container.

## Options

Specify exactly one image source: `image` to run an existing image or `build` to build one from a local context.

| Option              | Default       | Meaning                                                                                                                                                                |
| ------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `image`             |               | Image to run                                                                                                                                                           |
| `build`             |               | `{ context, dockerfile?, target?, args? }`. `dockerfile` defaults to `Dockerfile`, `target` to the last stage. Build time does not count against the readiness timeout |
| `pull`              | `missing`     | Pull policy for `image`. Not allowed with `build`                                                                                                                      |
| `port`              |               | Container port published on `127.0.0.1` at a random host port                                                                                                          |
| `hostPort`          | random        | Fixed host port for `port`. Sessions that run together collide on it                                                                                                   |
| `network`           | own network   | `'host'`, see below                                                                                                                                                    |
| `env`               |               | Environment. Values can be references to other resources                                                                                                               |
| `command`           | image command | Replaces the image command                                                                                                                                             |
| `ready`             | TCP, 30 s     | `{ type: 'tcp' }`, `{ type: 'exec', command }` or `{ type: 'http', path, status? }`, each with `timeoutMs?`                                                            |
| `afterReady`        |               | Async function run after readiness and before dependents, for a seed. A failure fails the resource                                                                     |
| `expose`            |               | Functions that build extra outputs from `{ host, port }`                                                                                                               |
| `binds`             |               | Host path to container path. Add `:ro` for read-only                                                                                                                   |
| `volumes`           |               | Container paths that get an anonymous volume, deleted with the container                                                                                               |
| `capDrop`, `capAdd` |               | Capability names without `CAP_`. Drops apply first, so `ALL` plus a few is an allowlist                                                                                |
| `stopTimeoutMs`     | `10_000`      | Milliseconds to wait for the container to exit after its stop signal. Use `0` to allow immediate termination.                                                          |

Tinfra resolves relative host paths in `binds` against the working directory. A missing path causes startup to fail before Tinfra creates the container.

The binding exposes `host`, `port` and `address`, plus one output for each key in `expose`.

Built-in resources such as `postgres()` accept `image`, `pull`, `port`, `hostPort`, `env`, `command` and `ready.timeoutMs`. You can adjust how long Tinfra waits for the built-in readiness probe, but you can't replace the probe itself.

## Give a container time to stop

Tinfra asks each container it started to stop before removing it and its anonymous volumes. The process receives the image's stop signal, usually `SIGTERM`. If it exits early, Tinfra doesn't wait out the rest of the grace period.

Set `stopTimeoutMs` to a whole number of milliseconds. Docker accepts whole seconds, so it rounds up: `500` ms gives the process one second, `1_500` ms gives it two, and `0` stays zero. When migrating from `stopTimeout: 30`, use `stopTimeoutMs: 30_000`.

This grace period is per container. It can't extend the [project's cleanup deadline](/guides/projects/#give-cleanup-more-time). If the deadline expires, Tinfra attempts forced removal and fails the run if it couldn't confirm cleanup in time.

## Host networking

Use `network: 'host'` when a container needs to reach the host's `127.0.0.1` or listen directly on a fixed host port. This mode requires a Linux Docker engine. On Docker Desktop, the engine runs inside a virtual machine.

Host networking bypasses port publishing. Set `port` to the port the program listens on and omit `hostPort`, which Tinfra rejects in this mode. Two concurrent sessions cannot both bind the same address and port. The following proxy needs port 18081 to be free:

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { container } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind(
  'proxy',
  container({
    image: 'nginx:stable-alpine',
    network: 'host',
    port: 18081,
    env: { PROXY_PORT: '18081' },
    binds: { './proxy.conf': '/etc/nginx/templates/default.conf.template:ro' },
    capDrop: ['ALL'],
    capAdd: ['NET_BIND_SERVICE', 'CHOWN', 'SETGID', 'SETUID'],
    volumes: ['/var/cache/nginx'],
    stopTimeoutMs: 30_000,
  }),
);
```

At startup, the Nginx image substitutes `${PROXY_PORT}` in the mounted template with the value from `env`:

```text title="proxy.conf"
server {
  listen ${PROXY_PORT};
  location / { return 200; }
}
```

## Docker connection

| Call                                 | Talks to Docker through                                                                                                            |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `docker()`                           | The `docker` command, with your `docker login` credentials. `binary` names another executable                                      |
| `docker({ via: 'api', connection })` | The Engine API. `connection` takes `socketPath`, or `host`, `port` and `protocol`. Without it, `DOCKER_HOST` or the default socket |
| `testcontainers()`                   | The Testcontainers library, loaded on first use                                                                                    |

When `docker()` starts its first container, it also starts a cleanup process (`testcontainers/ryuk`) with the Docker socket mounted. This process removes the containers even if the test process terminates abruptly, including after `kill -9`.

If the socket cannot be mounted, the first container fails to start. In that environment, `docker({ reaper: false })` disables the cleanup process. Tinfra can then remove containers only on a clean exit.
