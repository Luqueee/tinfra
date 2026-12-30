## ADDED Requirements

### Requirement: Integrate Bun's test runner

The environment SHALL offer `bunTest` from `tinfra/bun-test`, a `Runner` over `bun:test` that implements the same runner port as `vitest` and `nodeTest` with no change to the port. Its per-test options SHALL be Bun's own (`timeout`, `retry`, `repeats`), passed next to `needs`. Each test process SHALL read the session outputs from `TINFRA_OUTPUTS`, as `nodeTest` does, and every test file SHALL open its own suite scope.

#### Scenario: Declare tests with Bun

- **WHEN** a test file calls `t.test(bunTest)` and runs under `tinfra test --runner=bun:test`
- **THEN** each test receives the bindings listed in its `needs`, and the file's scopes close after its last test

#### Scenario: Run a Bun test file directly

- **WHEN** a file that uses `bunTest` runs with plain `bun test`, outside `tinfra test`
- **THEN** it fails because the managed session outputs are unavailable
