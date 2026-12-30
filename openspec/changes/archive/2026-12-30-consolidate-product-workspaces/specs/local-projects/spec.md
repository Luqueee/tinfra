# Specification Delta

## ADDED Requirements

### Requirement: Share project operations across terminal and programmatic callers

The proposed `tinfra/project` entry SHALL expose reusable Promise-based operations for selection, loading, setup, discovery, generation, checking, observation, introspection, cleanup and test execution. Callers SHALL receive structured results, failures and events without installing the CLI, parsing terminal text or changing global exit state. Existing trust, consent, cancellation and ownership rules SHALL still apply.

#### Scenario: Check generated outputs from either surface

- **WHEN** a CLI command and a programmatic caller check the same projects and output root
- **THEN** the same operation returns the same drift and unknown paths without writing files or starting resources; each caller presents the outcome independently

#### Scenario: Run a command in the terminal

- **WHEN** the CLI invokes a shared project operation
- **THEN** it translates the result at the terminal boundary and preserves the command's outcome, output semantics and exit status

#### Scenario: Run and cancel the same tests programmatically

- **WHEN** a caller uses the same runner, filters and signal without invoking the CLI
- **THEN** resource selection, startup, inference, runner cancellation and teardown follow the same rules as the command, and runner and cleanup failures are both preserved

#### Scenario: Configure a project without starting it

- **WHEN** a caller inspects a project or plans a setup or generation change that requires confirmation
- **THEN** it receives bounded evidence and the proposed action without project execution, browser observation or writes until an explicit permitted operation is invoked

## MODIFIED Requirements

### Requirement: Execute a project

`tinfra test` SHALL host the project's resources once rather than once per worker, pass their outputs to the runner and release the host after execution. Programmatic execution SHALL use `tinfra/project` without needing `@tinfra/cli`.

#### Scenario: Use a generated client in a project test

- **WHEN** a source-backed service binding supplies its generated contract and a test requests that binding
- **THEN** the fixture provides a typed HTTP client whose response validation follows the HTTP adapter contract

#### Scenario: Invoke project commands programmatically

- **WHEN** a caller uses `tinfra/project`
- **THEN** `generateProjects` and `checkProjects` accept the documented source-binding selection, working directory and cancellation options, and `testProjects` accepts working directory, runner and cancellation options

#### Scenario: Report programmatic generation and drift

- **WHEN** `generateProjects` or `checkProjects` is called
- **THEN** it returns generated paths or stale paths per source binding respectively; `checkProjects` returns drift rather than throwing merely because files are stale

#### Scenario: Report CLI drift

- **WHEN** `tinfra generate --check` finds missing or changed artifacts
- **THEN** the CLI fails with the affected paths and an instruction to run generation; when none are stale it reports the project as up to date

#### Scenario: Run an object-based project

- **WHEN** `tinfra test` loads a `tinfra` object
- **THEN** it hosts the resources once, passes their outputs to the selected runner, defaults to Vitest, supports `--runner=node:test`, and closes the host after execution

#### Scenario: Cancel programmatic execution

- **WHEN** an `AbortSignal` is supplied to a programmatic command
- **THEN** it is propagated to discovery and execution, and aborted source-binding iteration stops rather than starting the next binding
