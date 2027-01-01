# Proposed 1.0 delta: data access capabilities ([D14–D15](../../plan.md), ADR 0013, TINFRA-SPECIFICATION §§7, 11)

## MODIFIED Requirements

### Requirement: Drive a database through a driver port

A driver value SHALL connect from outputs, expose a `DatabaseSchema` catalog and handle select, count and insert statements as data. The core, introspection and client SHALL NOT import a technology. Raw SQL is a separate, optional capability, not a way to implement the base contract. Third-party drivers SHALL work without changes to the runtime or runners.

#### Scenario: Use a driver that is not PostgreSQL

- **WHEN** a schema is bound on a conforming in-memory resource with an ordered primary key but no SQL support
- **THEN** introspection, `get`, `first`, `one`, `find`, `count` and `insert` work through its ordinary statements and the inferred client has no `sql` member
- **AND** a dynamic request for a missing capability fails before sending a statement, rather than evaluating a default vendor SDK

#### Scenario: Change the driver without changing tests

- **WHEN** a consumer replaces one owned driver with another that implements the same capabilities
- **THEN** tests using their common operations need no vendor branch, and replacing it with a narrower driver removes unsupported members from completion and rejects their use

## ADDED Requirements

### Requirement: Prove the row representation of an optional SQL capability

An SQL driver SHALL advertise named object rows only if it returns and checks string-keyed records for every returned row in that mode. Such rows SHALL infer `Readonly<Record<string, unknown>>` without a validator. Any other or erased representation SHALL infer `unknown`. A driver SHALL NOT claim column names or types from the query text, catalog, or a caller-supplied result generic.

#### Scenario: An object row is not a typed record of the application

- **WHEN** a named-row driver executes `SELECT id FROM invoices` with no validator
- **THEN** a caller can read `row['id']` as `unknown`, cannot assign it directly to `number` or mutate the record through its public type, and has no proof the column exists
- **AND** a driver returning a tuple, null or a primitive in that mode fails conformance and the operation fails without leaking the row

#### Scenario: A positional or unproven driver

- **WHEN** the driver returns positional rows or its named-row guarantee was lost through a wider annotation
- **THEN** a raw row cannot be indexed without narrowing; an explicit Standard Schema still validates the actual input and infers its output, with no fabricated conversion to a record

### Requirement: Tie a written row to one table or collection

`insert` and `get` SHALL type the table or collection name together with its value or key, for relational and document clients. A name typed as a union SHALL NOT accept a value that suits only some of its members. The inferred result SHALL stay that of the named table or collection.

#### Scenario: A union of names

- **WHEN** `insert` receives a name typed `'users' | 'invoices'` and a row that suits one of them
- **THEN** type checking fails, and it passes in each branch once the name is narrowed

### Requirement: Keep the optional capability on the managed connection

A driver providing SQL SHALL pass the base and SQL conformance cases. Cancellation, lazy acquisition, isolation and cleanup SHALL apply to validated and unvalidated statements alike. An owned connection SHALL use the effective scoped database and close before it. No implicit data client, including SQL, SHALL be offered by a borrowed replacement.

#### Scenario: Use a private database without a second pool

- **WHEN** a managed service writes to its test copy and a test uses a table helper and an SQL tag on that binding
- **THEN** they see that copy, not a template or another worker's writes; the tags reuse the managed connection and native handles never cross worker boundaries

#### Scenario: Fail or cancel a statement

- **WHEN** execution fails, is cancelled or produces invalid output and closing the resource also fails
- **THEN** the original cause or cancellation remains identifiable, cleanup is attempted once and reported separately, and diagnostics expose no credentials, parameter values or rows
- **AND** a borrowed override cannot recover the former driver's client through a stale binding or by omitting the schema

### Requirement: Dial again after a refused connection

A data client that connects on first use SHALL share one pending attempt among its calls. A refused attempt SHALL fail them all, release what it took once and not be kept: the next call SHALL dial again. A disposed or cancelled client SHALL NOT dial. Reconnecting a lost, already opened connection is the driver's matter.

#### Scenario: The server recovers between two tests

- **WHEN** the first call of a relational, document or key-value client is refused and the server then accepts connections
- **THEN** the next call, from the same or a later test sharing that client, connects and answers
