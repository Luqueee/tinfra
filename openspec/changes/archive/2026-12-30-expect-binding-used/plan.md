# Fail a session when a binding that had to be used was not

Projects replace a dependency with a simulator and redirect a service to it (Kena `labs`: the real Discord Core to a Discord simulator through a Node preload; other services through a private `/etc/hosts`). If the redirect silently stops working, the service talks to the real thing or to nothing and the session can still pass. The maintainer approved one opt-in declaration per binding: it must have been used, or the session fails naming it.

## Phase 1 — API

- [x] `bind(name, resource, { expect: { used, reason? } })` and the same optional field on `Resource`, carried like `timeoutMs`/`isolate`/`fresh`/`keep` (`ownSettings`). No new exported symbol.
- [x] `Host.close(options?: CloseOptions)`: `failed: true` skips the checks. `CloseOptions` already existed.
- [x] Evaluation in `Acquired.release` (`runtime/environment/core/hosting`), the single place where a session's resources are released: before the scope that holds them closes.
- [x] `tinfra test` tells `Host.close` whether the run failed.
- [x] Delta spec for `environment-lifecycle`, README, projects guide, API report.

## Phase 1b — Follow-ups

- [x] `expect.timeoutMs` (positive integer, default 30 000) replaces the fixed deadline; validated when the session is planned, named by binding, and the failure says the actual deadline.
- [x] Tests: the Vitest worker path (one check per run, never in a worker), standalone `use()` (passing, failing, unstarted), deadline and its validation. Distribution consumer covers `timeoutMs`.

## Phase 2 — Proof

- [x] Unit tests (`test/runtime/environment/expect.test.ts`, `test/project/expect-used.test.ts`): order, skipped when not started, message with binding and reason, throwing probe with cause, several bindings, `failed` skips, `start`/`session`, per-scope refusal, and `runTinfra` with Vitest for a passing and a failing run.
- [x] Distribution consumer `project/consumer-expect.{ts,mjs}`.
- [x] End-to-end in a throwaway project with a process service that counts requests and `tinfra test --runner=node:test`: a test that calls it exits 0; one that does not exits 1 with the message; one that fails keeps its own failure.

## Decisions

- **A (probe) over B (observe connections).** The service port is chosen by the provider and appears as `ref` outputs, containers can use host networking, and clients speak WebSocket, gRPC or UDP-less protocols; a TCP relay in front of every port would change addresses the client sees and still cannot tell a health check from real use. The project knows what "used" means for its resource (a `/requests` endpoint, a log, a counter), and a probe works for any resource kind and any client language.
- **Option on `bind`, mirrored on `Resource`.** The runtime options that follow a resource (`timeoutMs`, `isolate`, `fresh`, `keep`) live in `BindingOptions` and are copied onto the `Resource` by `environment()`; `expect` does the same, so `include`, `with` and `Tinfra.host` need no special case.
- **Receives outputs, not a client.** Outputs are plain strings, available in the process that releases (the host of `tinfra test`), and are what the test of a client binding is built from. Building the typed client there would need its scope and generation context for no gain: a probe needs the `url`.
- **Evaluated in `release`.** `Host.close`, `session.close`, `start()` disposal and the on-demand scopes all end in `Acquired.release`, so one implementation covers them. With `tinfra test` the host closes once, after the runner, so the check runs once per run.
- **Earlier failure wins.** `failed: true` skips the checks: an unused simulator is expected when a test crashed first, and reporting both would hide the cause. If the check fails and the release also fails, both are reported in an `AggregateError`.
- **Not for per-scope bindings.** One check per session cannot say which private copy had to be used.
- **No outputs in messages.** Only the binding name and the project's own `reason` are printed; a probe error is shown as its `cause`, like any other.

## Open questions

- A test that requests bindings with `use()` outside `tinfra test` starts them per test, so `expect` is checked at the end of each such test; a project that wants one answer for the whole run should use `tinfra test`.
- **Launcher and CLI version skew.** The `tinfra` launcher runs `@tinfra/cli@<version of the tinfra package that holds the launcher>` (`launch.ts`, `manifestVersion`), and the published CLI depends on that exact `tinfra` version, so a released pair cannot skew. A checkout or link whose `package.json` still says a published version (today `0.2.0`, published before this feature) gets the published CLI, which calls `host.close()` without `failed` (checked in the `tinfra@0.2.0` tarball): a failing run then also reports the unused binding as `Execution and cleanup failed`. Not changed here because the fix is a decision about unreleased checkouts, not the launcher: a pin cannot tell them apart. Options: run the sibling `packages/cli` build when the launcher lives in a workspace checkout, or bump the version of `main` right after each release.
- Programmatic `await using` cannot pass `failed`: if the body throws and the check also fails, the language reports a `SuppressedError` with the original as `suppressed`. Calling `scope.close({ failed: true })` from `session()` skips the check.
- Outputs are strings only; a probe that needs the typed client builds it from `url` itself.
