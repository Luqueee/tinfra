---
title: Example projects
description: Find a runnable project by the behavior you want to test and the tools available in your environment.
group: Examples
order: 400
---

The examples are grouped by their runtime requirements. Open a project's directory to inspect the test, its `tinfra.config.ts` and the files they load together.

## Before you start

Use Node.js 24 or Node.js 26 and later, together with Bun 1.5.0. The commands below check out `main`, which may include changes that aren't available on npm yet:

```sh title="Terminal"
git clone https://github.com/tinfra-dev/tinfra
cd tinfra
bun install --frozen-lockfile
```

Run each `bun run` command from the repository root. Check the runner's final summary to confirm the tests passed.

## No Docker

| Example                                                                                      | Shows                                                                                          | Run                         |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------- |
| [http](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/http)           | A typed success response and a declared error from a users service                             | `bun run example:http`      |
| [grpc](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/grpc)           | A gRPC method called through its protobuf descriptor, and a refused call by its status code    | `bun run example:grpc`      |
| [object](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/object)       | A borrowed database URL, a service that reads it, a per-test directory and a per-session value | `bun run example:object`    |
| [node-test](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/node-test) | The `object` project under `node:test`                                                         | `bun run example:node-test` |
| [bun-test](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/bun-test)   | The `object` project under `bun:test`                                                          | `bun run example:bun-test`  |

For a scripted setup with `@tinfra/kit`, see [Script a setup with Kit](/guides/kit). The example writes a configuration in a temporary directory and probes the result.

## Docker

Use a disposable clone for the Compose and schema examples. Their scripts delete the example's `.tinfra` directory. The first run also downloads any missing container images.

| Example                                                                                          | Shows                                                                                                                      | Run                           |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| [containers](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/containers)   | One Postgres container shared by a service and its tests                                                                   | `bun run example:containers`  |
| [compose](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/compose)         | A Compose file as the infrastructure, with generated types. Needs the Compose plugin                                       | `bun run example:compose`     |
| [database](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/database)       | A typed PostgreSQL schema and a database per test                                                                          | `bun run example:database`    |
| [mysql](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/mysql)             | The same on MySQL 8                                                                                                        | `bun run example:mysql`       |
| [cache](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/cache)             | One client on Redis, Valkey and Dragonfly, with a server per test                                                          | `bun run example:cache`       |
| [go-checkout](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/go-checkout) | Two Go services and PostgreSQL: a billing reply is lost after commit, the retry leaves one invoice and one order. Needs Go | `bun run example:go-checkout` |

`bun run example:go-checkout:go-test` runs only the Go test path of `go-checkout`.

## Browser

Install each browser example's dependencies in its application directory. The root scripts don't install packages for these standalone applications.

| Example                                                                                                    | Shows                                                                     | Run                     |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------- |
| [next-ssr](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/next-ssr)                 | Next.js server rendering checked with a reviewed web contract in Chromium | Follow its README       |
| [react-router-ssr](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/react-router-ssr) | A form filled through a model generated by observation, after consent     | Follow its README       |
| [observed-ssr](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/observed-ssr)         | A test that reuses a saved observation of a server-rendered page          | No run script or README |

See [Test a site in a browser](/guides/browser).

## Workspaces

| Example                                                                                                        | Shows                                                                                                           | Run               |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------- |
| [oci-workspace-http](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/oci-workspace-http) | One HTTP test with `fetch` against an executable, as a local process or in a Nestlet workspace (Linux with KVM) | Follow its README |

Both modes use a workload built from Nestlet's fixtures. Choose local mode if KVM is unavailable. See [Run in a workspace](/guides/workspaces) for setup instructions.

## Step-by-step versions

[PostgreSQL in parallel](/recipes/parallel-postgres-vitest), [Go backend](/recipes/go-backend), [lost response and idempotency](/recipes/retry-after-lost-response), [polyglot services](/recipes/polyglot-services) and [an existing REST API](/recipes/existing-rest-api).
