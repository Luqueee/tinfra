## MODIFIED Requirements

### Requirement: Report failures with stable codes

Failures raised by the environment SHALL be `TinfraError` values with a stable snake_case `code`, a human-readable message and, when there is one, the original error as `cause`. Codes include `resource_failed`, `dependency_cycle`, `timeout`, `unknown_binding`, `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`, `missing_resource`, `missing_schema`, `migration_failed`, `missing_output` and `missing_binary`. This describes implemented behavior (ADR 0010).

#### Scenario: Branch on the failure kind

- **WHEN** a caller starts a binding that does not exist, or two bindings reference each other
- **THEN** the rejection is a `TinfraError` whose `code` is `unknown_binding` or `dependency_cycle` respectively

#### Scenario: Keep the original cause

- **WHEN** a resource fails while it is acquired
- **THEN** the `TinfraError` has code `resource_failed` and carries the original error as `cause`

#### Scenario: A declared executable is missing

- **WHEN** a session starts a service whose `requires` names an executable that is not on its `PATH`
- **THEN** the rejection is a `TinfraError` with code `missing_binary` and nothing has started
