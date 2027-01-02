# Tinfra

> Open-source TypeScript toolkit for integration tests against real services, databases, containers and network failures, run by Vitest, node:test or bun:test.

Tinfra starts what a test needs, waits until it is ready and releases it. A test takes bindings by destructuring its callback. It is not a test runner. `tinfra test` infers those bindings by default. See [how Tinfra infers what a test uses](/guides/projects#how-tinfra-infers-what-a-test-uses). The project is experimental and its API can change before 1.0.

## Problems it solves

Starting and cleaning up services around tests, parallel tests sharing a database, wiring service URLs, typed clients for services in any language, retries after lost HTTP responses, and two operations that arrive at the same time.

## When to use it, and when not

Use it when tests need several wired resources or a private database per test. Prefer Supertest for an importable Node.js app with no infrastructure, Docker Compose alone for one shared stack, and Testcontainers when you only need containers or TCP-level faults.

## Install

`npx tinfra create demo` runs a demo without Docker. In a project: `npm install --save-dev tinfra @tinfra/cli vitest@5`.

## Requirements

Use Node.js 24 for these CLI examples. Docker for the containers, databases, caches and Compose stacks that Tinfra starts; resources you already run, bound with `external`, need none. Go 1.25 or newer for the Go checkout. Runners: Vitest 5, node:test, bun:test.

## Core concepts

Resources, bindings, dependencies through `ref`, readiness, reverse-order release, per-test or per-file isolation, contracts and clients.

## Known limitations

Source analysis covers only known frameworks and patterns. Compose support is a subset. `network()` breaks HTTP/1.1 calls only.

## Experimental

`network()` is a preview and may change in a minor version.

`check` from `tinfra/checks` has `idempotency`, `resilience`, `concurrency`, `eventually` and `sweep`. See [retries and lost responses](/guides/network-failures) and [two operations at once](/guides/concurrent-operations): `check.concurrency` runs two operations in both orders and then at once, and fails when the pair matches neither order, when the optional `verify` does not hold or when an operation crashes.

## Links

- [Documentation](/): start with an HTTP test or choose a guide by task
- [npm](https://www.npmjs.com/package/tinfra): the published package, its versions and README
