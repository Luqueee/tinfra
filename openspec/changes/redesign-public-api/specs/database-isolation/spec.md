# Proposed 1.0 delta: migration targets and private copies ([D11, D13, D16](../../plan.md), ADR 0013)

## MODIFIED Requirements

### Requirement: Isolate a database binding per test or suite

A binding SHALL accept `isolate: 'test' | 'suite'` for a capable resource. The effective outputs, bound clients and dependent services SHALL point at the same private copy for that test or test file respectively. Without isolation no private copy is implied. Internal check scenarios, controls, pairs and retries SHALL NOT create new resource scopes, reset storage or imply exclusive data of their own.

#### Scenario: Each test sees only its own data

- **WHEN** two tests use test isolation and the first test writes a row
- **THEN** the other test cannot see that row, and the first copy is removed on release subject to explicit retention

#### Scenario: One database per file

- **WHEN** two tests in one file request suite isolation
- **THEN** both see the same copy, another file sees a different one and a new test does not imply the first file's data was erased

#### Scenario: Multiple scenarios in one test

- **WHEN** a healthy control leaves an invoice and order, followed by an injected scenario, its retry and a later reference in the same test
- **THEN** all see one test database and the control's rows still exist; distinct case IDs are not data isolation and no Tinfra lifecycle hook truncates or migrates between cases
- **AND** separately owned test copies or explicit, independently routed scenario fixtures are required for simultaneous writers when whole-database attribution is needed

### Requirement: Prepare the schema once per session

For an isolated binding, the host SHALL prepare one fresh private template per session and binding, migrating only that template when configured. Tests SHALL never use it directly. The driver SHALL copy the prepared template without rerunning the command, or start empty when no migration is configured. No other connections may remain on a template being cloned. The owner SHALL remove the template on release.

#### Scenario: Copies carry the migrated schema

- **WHEN** two workers concurrently request the same isolated binding and create private databases
- **THEN** one template is prepared, the command runs once on it and never on the shared server database or individual copies, and both copies contain the migrated tables and seed data
- **AND** copy-based drivers without native template cloning preserve their existing conformance guarantees

#### Scenario: The migration fails

- **WHEN** the template command exits unsuccessfully
- **THEN** acquisition fails with `migration_failed`, the half-built template is cleaned up, no dependent or test uses it and cleanup errors remain visible alongside the cause

#### Scenario: A migration process group refuses a probe and escalation after accepting termination

- **WHEN** cancellation sends `SIGTERM` successfully but the process group then returns `EPERM` to both a status probe and `SIGKILL`
- **THEN** confirmation that the group disappeared within the remaining cleanup budget leaves only the original cancellation
- **AND** if the end cannot be confirmed, even when no time remains, the cancellation stays first and the cleanup failure retains the permission error without extending the deadline

#### Scenario: The probe succeeds but escalation is refused

- **WHEN** a process group accepts `SIGTERM`, a status probe succeeds and `SIGKILL` returns `EPERM`
- **THEN** with time remaining the refusal is reported immediately; with no time remaining cleanup reports an unconfirmed stop with the permission error as its cause
- **AND** cancellation stays first, and a refused initial termination is still a signal failure

#### Scenario: Evidence arrives too late

- **WHEN** a group accepts termination but its disappearance is first observed at or after the cleanup deadline, even because a timer or signal call returned late
- **THEN** the stop is not confirmed within budget; sending a final stop signal does not extend the deadline and a late timer wake does not trigger another probe
- **AND** a confirmation received before the deadline counts even when the caller resumes later
- **AND** a zero budget permits immediate attempts but no wait; an initial termination that finds no group needs no cleanup

#### Scenario: A copy is kept for diagnosis

- **WHEN** a failed test keeps a copy under `keep: 'on-failure'`
- **THEN** the copy is not reused as a template, never receives another automatic migration and remains subject to session cleanup, not cross-run persistence

#### Scenario: Reacquire after an uncertain command outcome

- **WHEN** an interruption leaves the effect of a non-idempotent migration unknown
- **THEN** a later acquisition cannot replay it on that same target on the assumption that nothing happened; cleanup and any new, demonstrably fresh preparation are distinct actions

### Requirement: Fail early and clearly when isolation cannot work

Before a selected PostgreSQL binding can be used, Tinfra SHALL verify the required driver, server version (13 or newer) and database creation privileges. Preparation and copy creation SHALL respect cancellation and the configured `startupTimeoutMs` bound. Drop and release SHALL have a separate bounded cleanup signal, not a cancelled startup signal. Diagnostics SHALL identify the missing requirement without exposing credentials.

#### Scenario: The driver is missing

- **WHEN** the PostgreSQL driver cannot be loaded for an isolated binding
- **THEN** preparation names the missing driver before starting dependents or invoking the test body with that binding

#### Scenario: An old server

- **WHEN** the server is older than PostgreSQL 13
- **THEN** preparation fails stating the minimum version

#### Scenario: No `CREATEDB` privilege

- **WHEN** the role cannot create databases
- **THEN** preparation fails naming the privilege without the URL or password

#### Scenario: A fork exceeds the startup budget

- **WHEN** the driver times out creating a private database
- **THEN** the binding is not handed out and the owner attempts bounded cleanup of only the resources it created
