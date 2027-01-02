# Examples

Most projects are a `tinfra.config.ts` (the resources) plus a test file (which binds Vitest with `t.test(vitest)`; the config cannot, because `tinfra test` loads it outside a test runner). Some start the TypeScript services in [servers](servers); Next.js and React Router are standalone applications. The examples use public APIs.

| Example                                  | Shows                                                                                                         | Needs               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------- |
| [object](object)                         | `tinfra.bind`, a borrowed resource, a service that reads it, a value built per test, `t.test(vitest)`         | Node                |
| [http](http)                             | A manual HTTP contract (Standard Schema) and a typed client bound as a per-test value                         | Node                |
| [grpc](grpc)                             | A gRPC service bound by its protobuf descriptor, asserting on a status code                                   | Node                |
| [oci-workspace-http](oci-workspace-http) | One HTTP test with `fetch` against the same executable locally or in a Nestlet workspace                      | Linux; KVM optional |
| [containers](containers)                 | A real Postgres started by `docker()`, shared by the service and the tests, released at the end               | Docker              |
| [compose](compose)                       | A Docker Compose file as the infrastructure: every service is a binding, started by the real `docker compose` | Docker              |
| [node-test](node-test)                   | The same project as `object`, run with `node:test` instead of Vitest (`--runner=node:test`)                   | Node                |
| [bun-test](bun-test)                     | Bind the Bun runner with `t.test(bunTest)` and select it with `--runner=bun:test`                             | Bun + Node          |
| [kit](kit)                               | `@tinfra/kit`: the script an assistant writes to inspect a project, write its configuration and probe it      | Node                |
| [database](database)                     | `tinfra introspect`: the schema of a real Postgres as a typed file, and the typed read client built on it     | Docker              |
| [mysql](mysql)                           | The same typed schema and per-test isolation on MySQL 8, with its own `mysql()` resource                      | Docker              |
| [cache](cache)                           | One key-value `client` for Redis, Valkey and Dragonfly, served by a single driver                             | Docker              |
| [go-checkout](go-checkout)               | Two Go services and PostgreSQL: lose a committed billing reply, retry, and verify one invoice and one order   | Go + Docker         |
| [next-ssr](next-ssr)                     | Next.js App Router SSR with a reviewed generated web model and a real browser test                            | Node + Chromium     |
| [react-router-ssr](react-router-ssr)     | React Router Framework SSR with static discovery, consented observation and a real browser test               | Node + Chromium     |

From the repository root:

```sh
bun install --frozen-lockfile
bun run example:object        # or example:http, example:grpc, example:node-test, example:bun-test, example:containers, example:compose, example:database, example:mysql, example:cache
```

Most examples use `tinfra test`; `compose` starts with `tinfra compose` and `database` uses `tinfra introspect`. The Go checkout uses `node:test` directly and starts its own Tinfra sessions. The Next.js and React Router examples have their own standalone installation instructions. Use Node 24 or Node 26 or newer for Vitest 5; Node 25 is unsupported. The container, Compose, database and Go checkout examples need Docker.

`object`, `http`, `grpc` and `kit` run in CI (`tests/projects/examples`). `containers` pulls `postgres:17` and is run by hand.

Running a test file with plain `bunx vitest` fails on purpose: the resources are acquired by `tinfra test`, which hands them to the Vitest workers. The workspace test script excludes this folder for that reason.
