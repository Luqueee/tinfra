# Plan

## Scope and decisions

Upgrade the pinned Bun toolchain from 1.4.2 to 1.5.0 (`packageManager`, `.bun-version`, CI `setup-bun`, the external-case `oven/bun` image and contributor documentation), and run the repository's own tests with `bun test` and type checking with `bun check`. Both are maintainer-approved amendments recorded in ADR 0001. Published packages run on Node and keep no Bun-specific API; Tinfra's Vitest runner adapter, `vitest`, `@effect/vitest` and `typescript` stay pinned. No behavior, public API or package boundary changes; `skip_specs: true`.

`bun test` runs with `CI=false`: `@effect/vitest` reads `it.only` while registering `it.effect`, and Bun throws on that access when `CI` is set. Oxlint's `vitest/no-focused-tests` replaces the focused-test guard that this disables. Bun's own formatter and linter are out of scope; Oxfmt and Oxlint stay.

## Phase 1: Pin Bun 1.5.0

**Contracts:** No public API changes.

**Tests:** `bun install --frozen-lockfile` and `bun run verify:fast` on Bun 1.5.0.

- [x] 1.1 Replace every 1.4.2 pin outside archived changes and the changelog.
- [x] 1.2 Verify install and `verify:fast` on Bun 1.5.0.

On Bun 1.5.0 the lockfile was unchanged, `bun install --frozen-lockfile` and the website build passed, and `bun run verify:fast` passed (234 test files, 1393 tests).

## Phase 2: Bun test and Bun check

**Contracts:** No public API changes.

**Tests:** `bun run verify:fast`; the browser, engine and integration suites under `bun test` where the host has their tools.

- [x] 2.1 Run `test:unit`, the CI unit, browser and integration steps, and the flaky-browser workflow with `bun test`, keeping their excludes and timeouts.
- [x] 2.2 Type check with `bun check` in `typecheck:generated`.
- [x] 2.3 Guard focused tests with `vitest/no-focused-tests`.
- [x] 2.4 Verify.

On this host the browser suite fails the same 4 tests under Vitest and `bun test` (102 pass in both), and the integration suites pass the same 229 tests in both; the shared failures come from local Go fixtures and stale `build/tmp` copies, not the runner.

## Phase 3: Bun APIs in tooling

**Contracts:** No public API changes. Published packages stay Node-only; Oxlint forbids `Bun` and `bun` under `packages/*/src`.

**Tests:** `bun check -p tooling/<name>`, Oxlint and `bun test` for each tooling project, `check:architecture`, `build`, `check:api` and `verify:fast`.

- [x] 3.1 Scope Bun types to the tooling projects and check them separately.
- [x] 3.2 Replace Node process, hashing, URL and async file APIs in tooling with Bun's, and move tooling tests to `bun:test`.
- [x] 3.3 Verify.

Process execution in `tooling/distribution` goes through a new `tooling/distribution/process` module, registered with maintainer approval and allowed in `api`, `build` and `consumer`.
