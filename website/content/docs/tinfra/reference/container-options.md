---
title: Container options
description: Configure container images, endpoints, mounts, readiness checks, host networking and stopTimeoutMs in Tinfra.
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
| `endpoints`         | none          | Give each listener a name and a `{ protocol, port, hostPort? }` declaration. By default Tinfra chooses a free host port on `127.0.0.1`.                                |
| `network`           | own network   | `'host'`, see below                                                                                                                                                    |
| `env`               |               | Environment. Values can be references to other resources                                                                                                               |
| `command`           | image command | Replaces the image command                                                                                                                                             |
| `ready`             | TCP, 30 s     | `{ type: 'tcp', endpoint? }`, `{ type: 'exec', command }` or `{ type: 'http', endpoint?, path, status? }`, each with `timeoutMs?`                                      |
| `afterReady`        |               | Async function run after readiness and before dependents, for a seed. A failure fails the resource                                                                     |
| `expose`            |               | Functions that build extra outputs from `{ host, port }`                                                                                                               |
| `mounts`            | none          | An array of host binds and anonymous volumes. Each target must be an absolute container path and appear only once.                                                     |
| `capDrop`, `capAdd` |               | Capability names without `CAP_`. Drops apply first, so `ALL` plus a few is an allowlist                                                                                |
| `stopTimeoutMs`     | `10_000`      | Milliseconds to wait for the container to exit after its stop signal. Use `0` to allow immediate termination.                                                          |

## Name the endpoints

A NATS server speaks a messaging protocol on one port and serves an HTTP health check on another. Give each a name so the readiness check and the application use the right address:

```ts title="broker.ts"
import { container } from 'tinfra/resources';

export const broker = container({
  image: 'nats:2.10-alpine',
  command: ['nats-server', '-m', '8222'],
  endpoints: {
    messages: { protocol: 'nats', port: 4222 },
    monitor: { protocol: 'http', port: 8222 },
  },
  ready: { type: 'http', endpoint: 'monitor', path: '/healthz' },
});
```

For a binding called `broker`, `broker.messages` is a `host:port` pair and `broker.monitor` is an HTTP URL. Use `ref(broker, 'messages')` to give the address to another service. HTTP and HTTPS endpoints return URLs. Other protocols return `host:port` unless you supply an `expose` function with the same name.

There are no automatic `host`, `port` or `address` outputs on `container()`. Without an endpoint, use an `exec` probe. If several endpoints could answer a probe, set `ready.endpoint` explicitly. To pin a host port, put `hostPort` next to that endpoint's `port`. Sessions that try to use the same fixed port collide.

## Mount files and storage

A bind such as `{ type: 'bind', source: './proxy.conf', target: '/etc/proxy.conf', readOnly: true }` makes an existing file available inside the container. Relative sources start at the working directory. A missing source fails before creation. Tinfra never deletes the host file.

A volume such as `{ type: 'volume', target: '/var/cache/nginx' }` creates anonymous storage. Tinfra removes it with the container. Use `readOnly: true` on binds instead of adding `:ro` to a path.

## Configure a built-in resource

Keep database and cache options at the top level and put execution settings in `container`. For example, `postgres({ database: 'shop', container: { image: 'postgres:17', ready: { timeoutMs: 90_000 } } })` gives the built-in check longer to run without replacing it.

The `container` block also accepts `pull`, `port`, `hostPort`, `env`, `mounts`, `capDrop`, `capAdd` and `stopTimeoutMs`. A `command` override cannot replace a command needed for authentication. Use the resource's own options to set credentials. Conflicting environment variables fail before startup.

## Give a container time to stop

Tinfra asks each container it started to stop before removing it and its anonymous volumes. The process receives the image's stop signal, usually `SIGTERM`. If it exits early, Tinfra doesn't wait out the rest of the grace period.

Set `stopTimeoutMs` to a whole number of milliseconds. Docker accepts whole seconds, so it rounds up: `500` ms gives the process one second, `1_500` ms gives it two, and `0` stays zero. When migrating from `stopTimeout: 30`, use `stopTimeoutMs: 30_000`.

This grace period is per container. It can't extend the [project's cleanup deadline](/guides/projects/#give-cleanup-more-time). If the deadline expires, Tinfra attempts forced removal and fails the run if it couldn't confirm cleanup in time.

## Host networking

Use `network: 'host'` when a container needs to reach the host's `127.0.0.1` or listen directly on a fixed host port. This mode requires a Linux Docker engine. On Docker Desktop, the engine runs inside a virtual machine.

Host networking bypasses port publishing. Set each endpoint's `port` to the port the program listens on and omit `hostPort`, which Tinfra rejects in this mode. Two concurrent sessions cannot both bind the same address and port. The following proxy needs port 18081 to be free:

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { container } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind(
  'proxy',
  container({
    image: 'nginx:stable-alpine',
    network: 'host',
    endpoints: { url: { protocol: 'http', port: 18081 } },
    env: { PROXY_PORT: '18081' },
    mounts: [
      {
        type: 'bind',
        source: './proxy.conf',
        target: '/etc/nginx/templates/default.conf.template',
        readOnly: true,
      },
      { type: 'volume', target: '/var/cache/nginx' },
    ],
    capDrop: ['ALL'],
    capAdd: ['NET_BIND_SERVICE', 'CHOWN', 'SETGID', 'SETUID'],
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
