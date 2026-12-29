# Proposed 1.0 delta: container declarations ([D01–D02, D05, pending P03](../../plan.md), ADR 0013)

## MODIFIED Requirements

### Requirement: Define container resources

The resource catalog SHALL provide PostgreSQL, MySQL and Redis definitions with technology-specific defaults and shared overrides. A configured relational resource SHALL use its schema, migrations and driver for introspection, typed access and isolation without connecting at declaration. Isolation requires permission to create databases. Unspecified host ports SHALL be chosen freely; pinned ports can collide across sessions.

#### Scenario: Override a resource default

- **WHEN** a caller supplies a supported image, port, environment or readiness override
- **THEN** the resource uses that override without requiring a new binding option or loading another technology's SDK

#### Scenario: Configure a relational client without prescribing option placement

- **WHEN** a consumer associates a schema and migration with a database using the approved composition surface
- **THEN** row types come from that schema and the same migration prepares the template; neither behavior requires a particular factory or binding argument order

#### Scenario: Isolate a MySQL resource

- **WHEN** a caller declares MySQL with migration instructions and binds it with `isolate: 'test'`
- **THEN** the migration runs once against a private template, each test gets its own migrated copy, and normal teardown removes the copies and template

#### Scenario: Wait for MySQL over TCP

- **WHEN** the server is still in socket-only initialization
- **THEN** the container is not ready until the final server responds over TCP

### Requirement: A container resource can carry a typed client

A container exposing `url` SHALL support a generic managed client factory alongside `source` and configured `openapi` output, just like a service. Client creation SHALL use the actual scoped endpoint and not be required for static generation.

#### Scenario: Contract on a container

- **WHEN** a container exposing `url` is bound with `client: http.bind(contract)`
- **THEN** the test receives `{ url, client }` with the contract's operations, independent of whether the contract was generated or handwritten

#### Scenario: Missing endpoint

- **WHEN** the factory requires an output the selected container does not provide
- **THEN** typing or planning rejects the combination rather than guessing a host port
