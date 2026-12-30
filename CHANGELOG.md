# Changelog

## 0.11.0

### Minor Changes

- Tests with `atOnce()` that pass today can fail after this update, because a crash now fails the test unless the scenario has `allowCrashes: true`. A crash is a status of 500 or more, returned or in the `response` of a thrown error, or a `TypeError`, which `fetch` throws when there is no answer. Before, a crash passed when the result was what one order leaves. Now `atOnce()` rejects with `operation_crashed`, and the message says which operation crashed and how often. An operation that crashes in both orders, before trying them at once, still rejects with `scenario_failed`.
- Tests with `survives()` that pass today can fail after this update, unless the scenario says `allowCrashes: true`. With two clients at once, a status of 500 or more, a closed connection or a thrown error with such a `response` now breaks the attempt, also when `check` holds. A small change that makes `run` throw an error with a status of 500 or more, such as `HttpStatusError`, now breaks too, and `allowCrashes` does not change that. Attempts with a broken call are as before.
- Tests declared with `t.test(runner)` get a `signal` in their second argument: `async ({ api }, { signal }) => …`. It aborts when the runner stops the test, so you can pass it to `fetch`, `atOnce()` or `survives()`. With `bun:test` it aborts only when the test has its own `timeout` and that time passes.
- `atOnce()` and `survives()` now see a refusal that a typed client reports without throwing, as `client.result()`, `client.raw()` and generated clients do. Before, a 4xx or 5xx returned that way counted as accepted, so a test could pass although the application had refused every request.

### Patch Changes

- `introspect` no longer runs a migration on a borrowed database, such as one made from `external()`. It rejects and asks you to migrate it yourself.
- `capAdd` and `capDrop` now reject names with the `CAP_` prefix, as documented. Write `NET_ADMIN` instead of `CAP_NET_ADMIN`.
- A failing cleanup no longer hides why a test or `run` failed. Before, you only saw the cleanup error. Now you get both: your error first, then the cleanup one.
- When two runs of an order differ, `atOnce()` now shows both values and also tells you to check `given`. When an OpenAPI document is over the slice limit, the error says how many operations and schemas it has and which `limits` to pass.
- When `atOnce()` or `survives()` fails, the error now points at the line of your test instead of at the inside of Tinfra. `atOnce()` also shows what `read` returned when only what was accepted differs.
- `tinfra generate` now stops before writing anything when a `contract.ts` was written by hand. Before, it could write the files of earlier bindings and then fail.
- If a run that uses a Compose file is killed, its containers and network are now removed within seconds. Before, they stayed running and `tinfra clean` did not find them. Tinfra starts a small container (`testcontainers/ryuk`) for this, as `docker()` already does; if it cannot start, you get a warning and your stack starts anyway.

  Compose files now also start in the Docker that `DOCKER_CONTEXT` and `DOCKER_CONFIG` select. Before, only `DOCKER_HOST` was used.

- A component that reports wrong outputs no longer shows their values in the error. Before, a password could appear in the log at the end of the message. Now it reads `[redacted]`. Values shorter than 4 characters, and those of a reply that Tinfra cannot read, are still not hidden.
- `sshDocker` no longer leaves a service running on your server when `ssh` is cut or the start is cancelled while the container is being created or started. Tinfra now removes that container. If you cancel while the image is still downloading, a stopped container may be left; it has the label `tinfra.workspace=ssh-docker`.
- Errors of `sshDocker` no longer contain the command that ran on the host, which includes the values of `env`. This happened when `ssh` failed without a message of its own and when a start was cancelled.
- `tinfra test` with Vitest could pass although the run had failed: a reporter or a shutdown step threw an empty value such as `undefined` or `0`, a global setup exited the process early, or the error message was very large. It now passes only after Vitest reports success, and otherwise fails and says why. When both the run and the shutdown fail, you see both errors.

## 0.10.0

### Minor Changes

- Add `atOnce()`, which runs two different operations at the same time and fails when the result is not what one after the other would leave, whichever goes first. It is a preview: its API may change in a minor version.

## 0.9.1

### Patch Changes

- The repository moved to [github.com/tinfra-dev/tinfra](https://github.com/tinfra-dev/tinfra), and the package links point there. Old links keep working.
- When a component fails to start, the error now always includes the last lines the component printed. Some of them could be missing before.

## 0.9.0

### Minor Changes

- A component can now run as a service of your project, as a local process and without a container. `tinfra` and `@tinfra/kit` add `defineComponentResource`, `projectComponents` and `runComponentResourceConformance`, and `tinfra cache pull` without a file preloads the components of your bindings (`--only=<binding>,...`). Component code is trusted code that runs with your user's privileges; it is not sandboxed.
- A local component can now be locked, built, verified and packed without publishing a package. `tinfra` and `@tinfra/kit` add `defineComponent`, `localFiles`, `loadComponents`, `components`, `ComponentError`, `runComponentSourceConformance` and `runComponentConformance`, and the CLI adds `tinfra component <lock|build|verify|pack> <file>`.
- Components can now be downloaded on demand and shared, verified, between the projects of one user. `tinfra` and `@tinfra/kit` add `httpArtifacts`, `jsdelivr`, `npmRegistry` and `cache.pull/list/verify/remove/prune`, `defineComponent` also takes a packed descriptor, and the CLI adds `tinfra cache`. `TINFRA_OFFLINE=1` forbids component downloads and `TINFRA_CACHE_DIR` moves the cache.
- Every `tinfra` command can now be run from code, without installing the CLI or parsing its output. `tinfra` adds `addProject` and `createDemo`, and `composeInfra` accepts a `signal`. `@tinfra/kit` exports the same operations as `tinfra`: `addProject`, `createDemo`, `generateProjects`, `checkProjects`, `testProjects`, `introspectProject`, `composeInfra`, `doctorProjects`, `cleanProjects` and `discoverWeb`. These functions never print, prompt or exit: they ask through `ask`, report through callbacks and fail with a `KitError` code such as `answer-required`.

### Patch Changes

- The npm package homepages and README now link to the documentation at [tinfra.dev](https://tinfra.dev/).

## 0.8.1

### Patch Changes

- Gin and Fiber discovery no longer fails when compiling the Go dependencies takes longer than 30 seconds, as with a cold build cache in CI. `go env` and `go list` now have 5 minutes and the analysis keeps 30 seconds; an explicit `analyzer` executable has 5 minutes 30 seconds for both.

## 0.8.0

### Minor Changes

- Gin and Fiber discovery now runs an analyzer bundled inside `tinfra` as WebAssembly, on your machine. You no longer install or compile a platform analyzer package: `tinfra` and `@tinfra/cli` no longer depend on `@tinfra/discovery-go-*`, and you can remove those packages from your project. A local Go toolchain (1.25 or newer) is still required to discover a Go project. A source that sets `analyzer` still runs that executable. `resolveGoAnalyzer()` without a path now fails, because no platform package is published.

## 0.7.0

### Minor Changes

- `tinfra test` now starts only the bindings destructured by inline test callbacks and their dependencies. Declare `const test = t.test(runner)` in the test file. If you register tests through shared wrappers or rely on starting every resource, set `.testing({ inferNeeds: false })` to keep the previous behavior.

### Patch Changes

- On Bun before 1.5.0, a Playwright browser launched after another one could hang on launch, on a new page or on `close()` until the test timed out. The driver now collects earlier pipes before it starts the browser. Upgrading Bun to 1.5.0 or later removes the underlying fault.
- `tinfra generate` now accepts `explode: false` on a scalar OpenAPI query parameter, which sends the same request as `explode: true`. It failed with `only form/explode query parameters are supported`. Arrays with `explode: false` are still rejected.
- `source.openapi.files` and `importOpenApi` accept TypeSpec `.tsp` files. They are compiled with the `@typespec/compiler` and `@typespec/openapi3` installed in your project (optional peer dependencies) and imported as OpenAPI 3.1. Compiling runs the libraries your files import.
- `tinfra test` now loads the Vitest installed in the project. In a project without `@tinfra/cli`, it failed with `Cannot find package 'vitest'`.

## 0.6.1

### Patch Changes

- The OpenAPI importer accepts `application/*+json` responses, such as `application/problem+json`.
- Do not remove the containers of a live process when the run that sweeps orphans uses another language or time zone.

## 0.6.0

### Minor Changes

- Add `network()` and `net.survives()`, which check that an application keeps its promises when a call to another service fails, its reply is lost, two clients act at once or the data changes slightly. It is a preview: its API may change in a minor version.

### Patch Changes

- A `job` whose command cannot start (a missing executable or a `cwd` without permission) now fails the session with `Job "<id>" could not start: <reason>` instead of waiting forever.

## 0.5.1

### Patch Changes

- Expose the real gRPC deadline in server call contexts for unary and streaming handlers.

## 0.5.0

### Minor Changes

- `microsandbox(options?)` runs each workspace as a Microsandbox microVM on this machine, from an existing OCI image, with the guest port mapped to a free host loopback port. `microsandbox` is an optional peer loaded when the first workspace starts.

## 0.4.0

### Minor Changes

- `tinfra test --runner=bun:test` runs the test files with `bun test --isolate`, and `t.test(bunTest)` from the new `tinfra/bun-test` subpath declares them. It supports `needs`, inferred needs, `use` and Bun's own test options (`timeout`, `retry`, `repeats`). It fails before starting anything when `bun` is not on the `PATH`.
- `t.run({ needs }, async ({ use }) => …)` acquires `needs` and what they need, runs the callback and always releases everything afterwards (success, throw, abort, SIGINT or SIGTERM), returning the callback's value. `t.up({ needs })` keeps the stack alive for interactive sessions and returns `{ use, stop }` with an idempotent `stop()` and `await using` support. Both use the same typed `use` as tests without `needs`, so scripts such as benchmarks need no test runner.

### Patch Changes

- The `host network` check of `runContainerConformance` now requires the container to serve a token written for that run. Another process that happened to take the same free port can no longer make a runtime that ignores `network: 'host'` pass the check.

## 0.3.0

### Minor Changes

- Feedback from the Kena labs sandbox:
  - `container()` takes `network: 'host'`, read-only or writable `binds`, anonymous `volumes`, `capAdd`/`capDrop` and `stopTimeout`; removing a container also removes its anonymous volumes. The engine conformance suite checks them, and the Testcontainers engine runs it against real Docker (#196, #199).
  - `tinfra test --logs` also writes the run's own output as `test.log`, and `--redact NAME,...` replaces the values of those environment variables with `<NAME>` in every log file (#197).
  - `pipe(fn)` composes stack helpers in application order: `tinfra.use(docker()).pipe(withDb).pipe(withApi)` (#201).
  - `bind(name, resource, { expect: { used, reason?, timeoutMs? } })` fails the session when a dependency was never used, checked after the tests and before release (#202, #205).
  - **Behaviour change:** `keys(pattern, { limit })` throws an error coded `keys_truncated` when more than `limit` keys match instead of silently returning the first ones; `{ partial: true }` keeps the old result (#206).
  - `database(n)` shares one connection per database number; each call gets its own handle and the connection closes with the last one (#206, #207).
  - Fixes: Puppeteer reports redirect hops Chrome sends without `beforeRequestSent` (#203); a service whose working directory does not exist fails with that path instead of crashing the CLI (#207); the `tinfra` command run from a checkout uses the CLI built beside it.
- Typed gRPC clients for streaming methods: `generateClients` emits server-, client- and bidirectional-streaming methods, not only unary ones (#186).
- `tinfra test --logs <dir> [--keep-logs <n>]` keeps the log of every service and job of a run in `<dir>/<run-id>/`, and only the `n` most recent runs (10 by default) (#188).
- `service({ requires: [{ bin, hint? }] })` declares the host executables a service needs: the session fails before starting anything when one is missing, and `tinfra doctor` reports them (#189).
- The typed key-value client adds `keys(pattern, { limit })`, `ttl(key)` and `database(n)` to select a logical database (#190).
- The CLI prints the cause chain of an error (`caused by:` lines) without `--verbose` (#191).
- `sweep()` from `tinfra/vitest` runs independent named checks over one scenario and reports every failure at the end instead of stopping at the first one (#192).
- The Go analyzer follows Fiber routes registered in other packages and through handler factories, and helpers that receive the Fiber context when their role is proven (#193, #194).
- The Nestlet runtime runs each workspace as a Nestlet machine through the `nestlet` package (optional peer, 0.3.0) instead of `@nestlet/client` 0.1.1, whose lease API Nestlet removed. The host must serve machines (`system`, with NAT) and offer the `tcp_forward` capability; a host without them fails with `NestletCapabilityError`.

## 0.2.0

### Minor Changes

- `service()` accepts `ready: { type: 'socket', path }` for a process that listens on a Unix socket, and `files` with a `{dir}` placeholder to write its configuration before it starts.

## 0.1.0

First release. APIs and CLI output may change before 1.0.
