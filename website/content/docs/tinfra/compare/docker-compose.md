---
title: 'Tinfra and Docker Compose'
description: 'Decide whether to keep your Compose file, run it from tests or declare resources in TypeScript.'
group: Compare
order: 310
seoTitle: 'Tinfra vs Docker Compose for integration tests | Tinfra'
---

[Docker Compose](https://docs.docker.com/compose/) describes how to run a multi-container application. Your test setup determines when to start that application, which tests share its data and when to remove it.

You can keep the Compose file and [run it from Tinfra](/docs/tinfra/guides/compose) alongside resources declared in TypeScript. The comparison below uses the [Compose 5.8.1 CLI](https://github.com/docker/compose/releases/tag/v5.8.1) with Docker running.

|                               | Docker Compose                                                                                                                                       | Tinfra                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Describes                     | Containers, networks, volumes                                                                                                                        | Containers, host processes, external systems, values                                   |
| Waits for readiness           | With `depends_on` and [`condition: service_healthy`](https://docs.docker.com/compose/how-tos/startup-order/); otherwise only that the container runs | Readiness check per resource                                                           |
| Ports                         | As written in the file                                                                                                                               | Random host ports per test session                                                     |
| Per-test state                | You script it                                                                                                                                        | `isolate`, `fresh`                                                                     |
| Test runner                   | None                                                                                                                                                 | Adapters                                                                               |
| Typed clients, network faults | No                                                                                                                                                   | Contracts; `network()` (preview)                                                       |
| Features supported            | All of Compose                                                                                                                                       | A [subset of keys](/docs/tinfra/guides/compose#supported-keys) when run through Tinfra |

If one stack serves the entire run, a shell script can tie its lifetime to the test command. Use a disposable project because the cleanup removes volumes.

```sh title="Terminal"
# Use a disposable project: down -v deletes its named and anonymous volumes.
export COMPOSE_PROJECT_NAME="integration-$$"
trap 'docker compose down -v' EXIT
docker compose up --wait && npm test
```

This approach works with any application language as long as the configured ports are available and tests clean up their own data. Keep using Compose directly if the stack relies on `build`, `profiles`, mounts, `secrets` or other keys outside the supported subset.

Tinfra is useful when tests in the same run need separate databases or when the application starts from source alongside the containers. The project can manage startup and cleanup for both the application process and the stack.
