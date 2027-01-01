---
title: 'How Tinfra works'
description: 'Understand how Tinfra connects a test to its dependencies and controls which resources tests share.'
group: Get started
order: 25
seoTitle: 'How Tinfra works: integration tests, isolation and lifecycle | Tinfra'
---

A test that calls an API may also depend on a database, even if it never queries the database directly. Tinfra manages those dependencies. Your test runner still discovers and runs the tests and reports the results of their assertions.

## Resources, bindings and dependencies

A resource describes a dependency such as a process (`service()`), a container (`container()`) or a PostgreSQL server (`postgres()`). Use `external()` for a system that already runs. A binding gives a resource or value a name in the project exported by `tinfra.config.ts`.

For example, a project can bind PostgreSQL as `db` and a service as `api`. Using `ref(db, 'url')` in the service's `env` tells Tinfra both where to get the connection string and which resource must be ready first. A test that destructures only `api` in its callback still gets a service connected to a running database.

## Lifecycle

Independent resources start in parallel. A process can be running before it accepts requests, so Tinfra waits for the configured readiness check before starting a dependent service. If startup fails, Tinfra stops starting new resources and releases the ones it acquired in reverse dependency order. In the example above, the API stops before the database.

With `tinfra test`, the CLI starts each shared resource once, and the test workers ask it for their outputs, which are strings. A test file that lists `needs` also runs without the CLI; each file then starts and stops its own resources. An `external` resource stays under its owner's control: Tinfra neither stops it nor resets its data. See [Share services between tests](/guides/projects).

## Contracts and clients

A contract describes the inputs and responses of each operation. A client bound to the contract validates both the request it sends and the response it receives. You can write the contract by hand or [generate it from source code or OpenAPI](/guides/generation).

If you only need the service address, pass its `url` to `fetch` without defining a contract. Database and cache clients let you prepare data before a request and check what the service stored afterward.

## Test runners

The adapter connects the project's bindings to your runner. Import it from `tinfra/vitest`, `tinfra/node-test` or `tinfra/bun-test` to match the runner selected by `--runner`. See [Use node:test or Bun](/guides/runners).

## Integration tests and end-to-end tests

An integration test can focus on the boundary between a service and PostgreSQL. Checking both the HTTP response and the stored rows helps locate a failure. If Billing saves an invoice but Checkout never receives the reply, the two tables show which part of the purchase completed.

An end-to-end test follows a user's path through the product, usually in a browser against a full local or deployed stack. Tinfra can [drive a browser](/guides/browser) to exercise the UI and routing. A local run cannot verify the configuration of a separate deployment.

## Database isolation strategies

Choose a strategy based on where the writes happen and which tests can run at the same time. A transaction opened by a test cannot roll back a write that a separate API process commits on another connection.

| Strategy                            | Works when                              | Cost                                                                                     |
| ----------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------- |
| Roll back a transaction per test    | Test and code share one connection      | A service in another process commits on its own connection, so rollback does not undo it |
| Truncate tables between tests       | Tests run one at a time on the database | Parallel tests see each other's rows                                                     |
| Unique keys or tenant per test      | Every query filters by it               | One missed filter leaks state                                                            |
| A database per test from a template | You can create databases                | A copy per test; `isolate: 'test'` does this                                             |
| A server per test                   | Tests need separate server state        | A container start per test; `fresh: 'test'` does this                                    |

For a working example with two files that insert the same primary key, see [Isolate PostgreSQL databases in parallel Vitest runs](/recipes/parallel-postgres-vitest).
