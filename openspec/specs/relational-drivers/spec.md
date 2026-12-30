# relational-drivers Specification

## Purpose

Define how a relational database technology plugs into Tinfra: one contract that every driver implements (a pure dialect plus Promise operations; Effect runs inside the core), the guarantees the core gives every driver, the errors every driver reports, and the strict shape every driver package folder has. It builds on the port of `database-driver`. Applicable: [ADR 0013](../../../docs/decisions/0013-infrastructure-importers-and-database-types.md), "Generalize, do not specialize" and "Effect" in `AGENTS.md`.

## Requirements

### Requirement: Implement a driver as a specification

A relational technology SHALL be supplied as a specification made of a pure dialect (identifier quoting and parameter placeholders) and Promise operations: `connect`, `close`, `query`, `catalog` and the technology-specific isolation operations. Tinfra SHALL build the `select`, `count` and `insert` statements from the dialect and check them against the schema.

#### Scenario: Add a technology with a different dialect

- **WHEN** a specification uses another quoting and placeholder style (`?`, backticks)
- **THEN** the same client operations produce valid statements for it, with every value as a parameter, and no change to the core

### Requirement: Run lifecycle in the core

Tinfra SHALL close each connection once and run everything that needs lifecycle (scopes, interruption, timeouts, cleanup) with Effect inside the core, so a specification never writes `try/finally` or cancellation plumbing and no Effect type appears in any exported signature. `AbortSignal` SHALL only be given to `connect`; cancelling an operation in flight is done by closing the connection.

#### Scenario: Close once

- **WHEN** a connection is disposed several times
- **THEN** the specification's `close` runs once

### Requirement: Keep one scope per resource

The core SHALL open one scope for each resource that has a client and SHALL acquire the driver connection in it, so that the connection lives as long as the resource and every operation uses it. Releasing the resource SHALL close the connection once, after the operations in flight settle, and a failure while closing SHALL be reported without replacing an earlier error.

#### Scenario: Close once after a failure

- **WHEN** a statement fails and the resource is released afterwards
- **THEN** the connection closes exactly once and the statement error is the one the caller sees

### Requirement: Report broken integrity rules portably

A specification MAY recognize native errors that report a broken integrity rule. Tinfra SHALL then fail the operation with a `ConstraintViolation` whose `kind` is `unique`, `foreignKey`, `notNull` or `check`, which names the table and, only when the database says which, the column, keeps the native error as `cause` and never includes a value, a connection URL or a credential in its message. Every other failure SHALL keep the message of the technology.

#### Scenario: Violate a foreign key

- **WHEN** an insert references a row that does not exist
- **THEN** the call fails with a `ConstraintViolation` of kind `foreignKey`, whatever the technology, and nothing is stored

### Requirement: Isolate databases through the contract

The core SHALL own the isolation lifecycle: unique names with a session prefix, one migrated template per session, one copy per scope, removal of every remaining database with the prefix when the session ends, and never dropping a database it did not create. A specification SHALL only provide `adminUrl`, `databaseUrl`, `check`, `createTemplate`, `copy`, `drop` and `list` for its technology. The migration command SHALL be run by the core, not by drivers.

#### Scenario: Add a second technology

- **WHEN** a second driver implements the four isolation operations
- **THEN** `isolate: 'test'` works for it with no change to the core and with the same cleanup guarantees as the first

### Requirement: Give every driver the same shape

Each driver folder of the package SHALL contain exactly `index.ts`, `driver.ts`, `dialect.ts`, `catalog.ts`, `isolation.ts`, `errors.ts` and, when it loads a client library lazily, `loader.ts`; and its tests SHALL mirror them under `test/<driver>/` with a mandatory `conformance.test.ts` that runs the shared conformance suite. The architecture check SHALL fail when a file is missing, unexpected or untested, and `dialect.ts` SHALL perform no I/O.

#### Scenario: Add a file that is not part of the shape

- **WHEN** a driver folder contains a file with another name
- **THEN** `bun run check:architecture` fails naming the folder, the file and the allowed names

#### Scenario: Skip the conformance test

- **WHEN** a driver folder has no `conformance.test.ts`
- **THEN** `bun run check:architecture` fails naming the missing test

### Requirement: Keep technologies out of the core and the container package

The environment core and container engines SHALL NOT import a database client library. Containerized resources SHALL use a database driver supplied as a value through the driver port. Importing `tinfra` SHALL load no database client library until a driver connects.

#### Scenario: Import without the client library

- **WHEN** a project imports `tinfra` in an installation where `pg` cannot be loaded
- **THEN** the import succeeds and the missing library is reported only when a PostgreSQL driver connects, naming it

### Requirement: Support technologies whose insert cannot return the row

A specification MAY provide `insert`, which stores one row and returns it as stored, for a technology whose `INSERT` has no `RETURNING`. Tinfra SHALL use it instead of the statement it builds from the dialect, SHALL map a broken integrity rule in it to a `ConstraintViolation` exactly as for any other statement, and SHALL keep checking the row it returns against the generated schema.

#### Scenario: Insert into a table without RETURNING

- **WHEN** a test inserts a row through a technology that provides `insert` and omits an auto-generated key
- **THEN** the call returns the stored row with that key set, and no `RETURNING` statement was built

#### Scenario: Violate a rule inside a custom insert

- **WHEN** the custom insert of a technology fails with a native integrity error
- **THEN** the call fails with a `ConstraintViolation` of the matching kind and stores nothing

### Requirement: Isolate databases on technologies without a native template copy

A technology without a way to create a database from a template SHALL implement `copy` by re-creating the objects of the source (tables with their keys, foreign keys and defaults) and copying their rows, and the core lifecycle SHALL guarantee the same naming, cleanup and ownership as for any other technology. Objects that cannot be copied SHALL be named in the documentation of that technology.

#### Scenario: Copy a schema with foreign keys

- **WHEN** a migrated template holds tables linked by a foreign key and a test forks it
- **THEN** the copy holds the same tables and rows, still enforces the foreign key, and the other forks and the template are unaffected

#### Scenario: Release removes only what Tinfra created

- **WHEN** the session is released
- **THEN** every database with the session prefix is dropped and databases without it are untouched
