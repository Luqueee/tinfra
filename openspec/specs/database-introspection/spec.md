## Purpose

Describe implemented database schema introspection and its generated schema artifacts. Evidence: `packages/tinfra/test/runtime/environment/introspect/introspect.test.ts`, `packages/tinfra/test/infrastructure/drivers/postgres/catalog.test.ts` and `packages/tinfra/test/runtime/environment/clients/database.test.ts`.

## Requirements

### Requirement: Introspect a bound schema source

Tinfra SHALL read a bound resource that provides a schema source and reject a resource that does not provide one. An owned resource SHALL remain acquired until schema reading finishes and then be released.

#### Scenario: Introspect an owned database

- **WHEN** introspection reads the schema of an owned bound database
- **THEN** the database remains available during the read and is released afterwards

### Requirement: Render and check database schemas

Introspection SHALL render the same typed schema text for the same database schema and support a non-mutating check for missing or stale generated schema files.

#### Scenario: Detect schema drift

- **WHEN** the current database schema differs from the generated schema file and check mode is selected
- **THEN** introspection reports the file as stale without replacing it

#### Scenario: Missing output in check mode

- **WHEN** the generated schema file does not exist and check mode is selected
- **THEN** introspection reports it as stale without creating it

### Requirement: Bind schema-aware database clients

A resource that supplies a database client SHALL expose a schema-aware client when bound with a schema. The client SHALL close before its owned resource is released.

#### Scenario: Release a bound client

- **WHEN** a schema-aware database binding is released
- **THEN** its client closes before the resource is released

#### Scenario: Bind a resource without a client

- **WHEN** a caller starts a schema-bound resource that offers no database client
- **THEN** the environment reports that the resource offers no database client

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

### Requirement: Limit database introspection and query behavior

Introspection SHALL read catalog schema information including columns, nullability, whether the database fills a column when it is omitted or always computes it, and ordered primary keys, through the driver of the resource. Schema-aware helpers SHALL expose `get`, `find` and `count` rather than claiming arbitrary ORM support.

#### Scenario: Read a PostgreSQL schema

- **WHEN** introspection reads the catalog of a supported database
- **THEN** it returns tables with typed columns, nullability, default and generated markers, and primary keys in their catalog order

#### Scenario: Cancel a schema read

- **WHEN** introspection is cancelled while the connection is opening
- **THEN** the driver releases its connection and introspection reports cancellation

### Requirement: Keep introspection explicit

Schema reading SHALL be a separate operation from static contract generation. A configured migration of an owned resource SHALL run as a program and argument array with `DATABASE_URL` in its environment before schema reading; check mode compares the rendered file but does not suppress acquisition or that migration.

#### Scenario: Check with a configured migration

- **WHEN** introspection of an owned resource runs in check mode with a migration configured
- **THEN** it still runs the migration before reading the schema, but does not write the generated schema file

Evidence: [ADR 0013](../../../docs/decisions/0013-infrastructure-importers-and-database-types.md), [introspection runner](../../../packages/tinfra/src/runtime/environment/introspect/run.ts), [PostgreSQL reader tests](../../../packages/tinfra/test/infrastructure/drivers/postgres/catalog.test.ts), [database client tests](../../../packages/tinfra/test/runtime/environment/clients/database.test.ts). Unlike the contract artifact manager, this schema writer does not establish manifest ownership or symlink protection; migration is a real mutation even in check mode.

### Requirement: Insert fixture rows

Schema-aware clients SHALL offer `insert(table, values)`, which stores one row and returns it as the database stored it, including values the database generated. Columns that the database fills when omitted or that are nullable SHALL be optional in the type; every other column SHALL be required; always-generated columns SHALL be rejected. The client SHALL offer no update or delete.

#### Scenario: Omit a generated identifier

- **WHEN** a test inserts a row without a column the database fills by default
- **THEN** the call returns the stored row with that column set, and the statement used parameters for every value

#### Scenario: Require a column without a default

- **WHEN** a test omits a non-null column that has no default
- **THEN** the call fails to type-check, and at runtime the database rejects the row and the error keeps its cause

#### Scenario: Insert with no values

- **WHEN** every column of the table is optional and the test passes no values
- **THEN** the row is inserted using the database defaults and returned

#### Scenario: Respect database constraints

- **WHEN** an insert violates a foreign key
- **THEN** the call rejects with a `ConstraintViolation` of kind `foreignKey` that keeps the database error as its cause, and stores nothing
