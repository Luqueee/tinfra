## MODIFIED Requirements

### Requirement: Request test bindings once

A Tinfra test run SHALL accept an inferred binding pattern by default unless the project explicitly disables inference. Explicit `needs` SHALL remain supported. Only the bindings requested directly SHALL be passed to the test; dependencies declared by resources or values SHALL be acquired transitively.

#### Scenario: An inferred test uses an alias

- **WHEN** a managed Tinfra test requests `{ sql: db }`
- **THEN** the callback receives the typed `sql` binding under the local name `db`
