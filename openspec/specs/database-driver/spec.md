# database-driver Specification

## Purpose

Define the port that lets one database technology be a value passed to Tinfra: how a driver connects, reads its catalog and runs the statements the schema-aware client needs, and what every driver must guarantee. The shared contract that builds drivers from a specification is in `relational-drivers`. Applicable decisions: [ADR 0013](../../../docs/decisions/0013-infrastructure-importers-and-database-types.md) and the "Generalize, do not specialize" and "Effect" rules of `AGENTS.md`.

## Requirements

### Requirement: Drive a database through a driver port

A database technology SHALL be supplied to Tinfra as a driver value that connects to a running resource from its outputs, reads its catalog as a `DatabaseSchema`, and runs data statements (select, count, insert) expressed as data rather than SQL. The core, the schema-aware client and introspection SHALL NOT import a database technology; a driver written outside this repository SHALL work without changes to them.

#### Scenario: Use a driver that is not PostgreSQL

- **WHEN** a test binds a resource whose driver is an in-memory implementation of the port
- **THEN** `introspect`, `get`, `find`, `count` and `insert` behave as they do for PostgreSQL, with no change in the client or the runner

### Requirement: Share client semantics across drivers

Validation that does not depend on the database SHALL run once, in the schema-aware client, before any driver call: unknown tables, filters on columns that cannot be compared, incomplete composite keys, unknown or always-generated insert columns, and rows that do not match the generated schema (reported as a stale schema). A driver SHALL only translate statements and map failures.

#### Scenario: Reject an invalid request before the driver is called

- **WHEN** a caller filters on a `json` column or inserts into an always-generated column
- **THEN** the client rejects the call and the driver receives no statement

#### Scenario: Report a stale schema in the same way for every driver

- **WHEN** a driver returns a row that lacks a column the schema declares
- **THEN** the client fails with the message that tells the user to run `tinfra introspect` again, and the message contains no row values

### Requirement: Release connections on success, failure and cancellation

Every connection a driver opens SHALL be released when the operation that opened it ends, whether it succeeds, fails or is cancelled, and a release failure SHALL never replace the original error. Cancelling an operation SHALL interrupt work in flight on its connection. Messages SHALL NOT contain connection URLs or credentials.

#### Scenario: Cancel while connecting

- **WHEN** the signal of an introspection or client operation aborts while the connection is opening
- **THEN** the driver releases the connection and the caller sees a cancellation, not a connection error

#### Scenario: Fail after connecting

- **WHEN** a statement fails after the connection opened
- **THEN** the connection is released and the error keeps the driver failure as its cause

### Requirement: Prove drivers with a conformance suite

The runtime SHALL provide a conformance suite that every driver passes, covering catalog reading, statement execution, error mapping, cancellation and release. The suite SHALL run against PostgreSQL and against an in-memory driver, which is the second implementation that proves the port.

#### Scenario: Run the suite against both drivers

- **WHEN** the suite runs against the PostgreSQL driver and the in-memory driver
- **THEN** both pass without driver-specific branches in the suite

### Requirement: Offer writes only on resources Tinfra starts

A schema-aware client SHALL be built only from a driver that the resource description of an owned resource supplies. Resources that are borrowed, such as `external()`, SHALL offer no client, so no statement of any kind can reach them through it.

#### Scenario: Bind a schema to a borrowed database

- **WHEN** a caller binds a schema to an `external()` resource and starts it
- **THEN** the environment reports that the resource offers no database client
