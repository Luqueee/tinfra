## MODIFIED Requirements

### Requirement: Run configured migrations before introspection

When configured, introspection SHALL run the migration with the database URL in `DATABASE_URL` before reading the schema, and SHALL fail if the migration fails. It SHALL NOT run a migration on a borrowed resource, also in check mode: it SHALL reject before it runs anything, with a message that says to migrate the database first and to remove the migration.

#### Scenario: Migration fails

- **WHEN** the configured migration command fails
- **THEN** introspection fails instead of reporting a successful schema read

#### Scenario: The database is borrowed

- **WHEN** a borrowed resource has a schema source with a migration, with or without check mode
- **THEN** introspection rejects and the migration does not run

#### Scenario: A borrowed database without a migration

- **WHEN** a borrowed resource has a schema source without a migration
- **THEN** introspection reads its schema
