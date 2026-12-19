## ADDED Requirements

### Requirement: Run tests with Bun

`tinfra test --runner=bun` SHALL host the resources once, start `bun test` on the selected files and hand the outputs to every file, honouring `inferNeeds`, `--only`, `--logs` and `--redact` as for the other runners. It SHALL fail with the exit code of `bun test` when a test fails.

#### Scenario: Tests pass

- **WHEN** `tinfra test --runner=bun` runs files that call `lq.test(bunTest)`
- **THEN** each test receives the bindings it needs and the command succeeds

#### Scenario: A test fails

- **WHEN** a test fails under `--runner=bun`
- **THEN** the resources are released and the command fails
