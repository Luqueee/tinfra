# Specification Delta

## ADDED Requirements

### Requirement: Every command has a programmatic operation

Proposed under ADRs 0004 and 0012 and Tinfra specification §9. Every existing and new CLI operation MUST be usable through both `tinfra` and `@tinfra/kit` without installing or invoking the CLI or parsing terminal output. Both MUST expose equivalent typed inputs, results, errors, cancellation and progress. Terminal formatting, argument syntax and process exit codes belong only to the CLI.

#### Scenario: An agent performs a command without a terminal

- **WHEN** a caller uses either package for the equivalent of `doctor`, `clean`, `generate`, `test`, `introspect`, `compose`, `create`, `add` or `discover-web`
- **THEN** the same options, selection, consent requirements, externally observable actions and failure reasons are available programmatically without an interactive prompt or changes to the caller's exit code

#### Scenario: A new tool is proposed

- **WHEN** a command or behavioral flag has no equivalent SDK and Kit operation
- **THEN** the command fails the release parity check until both installed consumers can exercise that behavior

### Requirement: Expose component authoring and maintenance as structured operations

Proposed. SDK and Kit MUST expose `components.{build,lock,verify,pack}` and `cache.{list,pull,verify,remove,prune}` as cancellable Promise operations with readonly TypeScript contracts. Results MUST include applicable identities, digests, byte counts, paths, actions and skip reasons. Failures MUST give a stable code, safe message and recovery hint. Logs and results MUST NOT disclose credentials.

#### Scenario: Prepare a known component without loading a project

- **WHEN** a script calls `cache.pull` with explicit component declarations and later calls `cache.verify` from the other package
- **THEN** the verified identities agree, the script can distinguish cached from downloaded entries, and neither operation starts the components

#### Scenario: Inspect versus execute

- **WHEN** an agent inspects a project that declares a remote component
- **THEN** inspection does not execute configuration, fetch files or run a build; evaluating trusted project configuration or running a build requires a separate explicit action

#### Scenario: A transfer fails

- **WHEN** an authenticated source rejects a request or the caller cancels it
- **THEN** the program can distinguish the causes without parsing prose, no secret appears in progress or diagnostics and the process remains under caller control
