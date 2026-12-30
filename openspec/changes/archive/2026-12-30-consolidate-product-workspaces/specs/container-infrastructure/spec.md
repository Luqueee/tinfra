# Specification Delta

## MODIFIED Requirements

### Requirement: Define container resources

The proposed `tinfra/resources` entry SHALL provide Postgres, MySQL and Redis resource definitions with technology-specific defaults and common overrides. An unspecified host port SHALL be chosen freely; an explicitly pinned host port may collide across sessions. A relational resource SHALL offer introspection, a typed client and per-test isolation through the database driver that matches its technology, and SHALL connect as an account that may create databases, because isolation needs it.

#### Scenario: Override a resource default

- **WHEN** a caller supplies an image, port, environment or readiness override
- **THEN** the resource uses that supplied option instead of its corresponding default

#### Scenario: Isolate a MySQL resource

- **WHEN** a test binds `mysql()` with `isolate: 'test'` and a migration command
- **THEN** the command runs once on a template, each test gets its own migrated database, and none is left once the session ends

#### Scenario: Wait for MySQL over TCP

- **WHEN** the MySQL container is still in its initialization phase, where its temporary server listens only on a socket
- **THEN** the resource is not ready until the server answers over TCP
