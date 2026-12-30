## ADDED Requirements

### Requirement: Run a project's tests with Bun

`tinfra test` SHALL accept `--runner=bun:test`, as SHALL `runner` in `testProjects` and the project options. It SHALL host the resources once, start `bun test` with one isolated module registry per file, hand the outputs to every file through `TINFRA_OUTPUTS`, propagate the exit status and close the host afterwards. Files and name filters SHALL be passed to `bun test`, and needs inference SHALL plan the same files.

#### Scenario: Run the tests with Bun

- **WHEN** the caller runs `tinfra test --runner=bun:test` in a project whose tests use `bunTest`
- **THEN** the resources start once, every file attaches to them, and the command exits with the status of `bun test`

#### Scenario: Bun is not installed

- **WHEN** `tinfra test --runner=bun:test` runs where no `bun` executable is on the `PATH`
- **THEN** it fails before acquiring any resource, saying that Bun is required for this runner

#### Scenario: Select Bun test files

- **WHEN** the caller runs `tinfra test --runner=bun:test` with or without files
- **THEN** without files every file that `bun test` discovers runs, and with files or filters only those run

#### Scenario: Reject an unknown runner

- **WHEN** a caller passes a runner other than `vitest`, `node:test` or `bun:test`
- **THEN** the CLI fails with usage guidance that lists the three runners

### Requirement: One launcher for process test runners

Launching `node --test` and `bun test` SHALL share one implementation that differs only in the command, its arguments and the default file patterns.

#### Scenario: Both process runners receive the outputs

- **WHEN** `tinfra test` runs with `--runner=node:test` or `--runner=bun:test`
- **THEN** the same launcher starts the runner's command over the planned files with `TINFRA_OUTPUTS` set
