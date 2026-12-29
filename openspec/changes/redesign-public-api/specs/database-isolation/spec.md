# Proposed 1.0 delta: migration targets and private copies ([D11, D13](../../plan.md), ADR 0013)

## MODIFIED Requirements

### Requirement: Prepare the schema once per session

For an isolated binding, the host SHALL prepare one fresh private template per session and binding, migrating only that template when configured. Tests SHALL never use it directly. The driver SHALL copy the prepared template without rerunning the command, or start empty when no migration is configured. No other connections may remain on a template being cloned. The owner SHALL remove the template on release.

#### Scenario: Copies carry the migrated schema

- **WHEN** two workers concurrently request the same isolated binding and create private databases
- **THEN** one template is prepared, the command runs once on it and never on the shared server database or individual copies, and both copies contain the migrated tables and seed data
- **AND** copy-based drivers without native template cloning preserve their existing conformance guarantees

#### Scenario: The migration fails

- **WHEN** the template command exits unsuccessfully
- **THEN** acquisition fails with `migration_failed`, the half-built template is cleaned up, no dependent or test uses it and cleanup errors remain visible alongside the cause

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
