# Proposed 1.0 delta: relational drivers ([D01–D02, D14–D15, P02](../../plan.md), ADR 0013, TINFRA-SPECIFICATION §§7, 11)

## MODIFIED Requirements

### Requirement: Keep technologies out of the core and the container package

The proposed composition core and container machinery SHALL NOT import concrete database client libraries. Resources SHALL obtain a driver as a value through the relational port. Importing `tinfra`, the resource, protocol or adapter catalog and creating a definition SHALL NOT load a database SDK until a selected operation needs a connection.

#### Scenario: Import without the client library

- **WHEN** a consumer imports `tinfra` and the catalogs in an environment without a resolvable `pg` implementation
- **THEN** composing a project succeeds without resolving `pg`; an actual PostgreSQL connection identifies the missing SDK, while unrelated clients still work

#### Scenario: A schema is already available

- **WHEN** a consumer associates a generated schema with an owned PostgreSQL binding
- **THEN** the bound client infers the schema's tables, rows and keys without inspecting a live database or connecting merely to obtain the types

## ADDED Requirements

### Requirement: Distinguish identity, ordered selection and exact cardinality

A schema-aware client SHALL offer `get(table, key)` by complete primary key, `first(table, filter?)` by ascending primary key, and `one(table, filter?)` for exactly one match. `get` and `first` SHALL return `undefined` on absence and require a key for these guarantees. `find` SHALL return all matches, ordered by the complete key where available; `count` counts matches. Omitting a filter means the whole table.

#### Scenario: Scalar and composite identity

- **WHEN** a table has a single numeric key and another has `(team, account)` as its key
- **THEN** `get` takes a number or a complete named key object respectively; wrong types, filters masquerading as keys and missing components fail type checking and invalid dynamic keys are refused before dispatch

#### Scenario: The first entry is not the first row inserted

- **WHEN** rows are inserted in reverse key order with a tie in the leading key column
- **THEN** `first` returns the least matching full key, matching the first element of `find` for unchanged data; no match gives `undefined`, an empty list and a count of zero respectively

#### Scenario: No deterministic order

- **WHEN** a schema declares no primary key
- **THEN** that table is absent from `get` and `first` completions and invalid at runtime for those operations; `one`, `find` and `count` remain available without an invented order

#### Scenario: Do not hide duplicates

- **WHEN** a filter or the whole table has zero, one or several matches
- **THEN** `one` rejects zero, returns one checked non-optional row, or rejects multiplicity respectively; it can request two rows in one statement, never just one or a separate count followed by a read
- **AND** diagnostics distinguish absence from multiplicity and identify table and filter fields without disclosing their values

#### Scenario: Seed through the same client

- **WHEN** a test omits a defaulted identity but supplies the required non-null columns
- **THEN** `insert` returns the actual stored row including its generated identity even on a driver without `RETURNING`; generated-only columns are not writable and constraint failures retain the portable kind and cause

### Requirement: Refuse a filter with an undefined value

`find`, `first`, `one` and `count` of a table SHALL refuse a filter that names a column with an `undefined` value, before the driver runs. The column is never dropped, since that would select more rows. `insert` SHALL still leave an `undefined` value out.

#### Scenario: A value missing at run time

- **WHEN** a test filters a table by `{ email: undefined }`
- **THEN** the call rejects and the driver receives no statement

### Requirement: Offer parameterized SQL with optional result validation

A capable driver SHALL expose `client.sql` as a tag even without a generated catalog. `sql(schema)` SHALL validate every returned row using Standard Schema and infer readonly arrays of its output. Without a validator the raw representation follows the [driver contract](../database-driver/spec.md). Interpolations SHALL bind values using the active dialect, never identifiers or SQL fragments. No plain-string executor or unchecked result generic is provided.

#### Scenario: SQL without a catalog

- **WHEN** a PostgreSQL or MySQL binding offers named rows but has no table schema
- **THEN** the SQL tags work without introspecting; table helpers are not inferred from arbitrary SQL, and selecting a string containing quotes and SQL punctuation preserves one parameter, not executable text

#### Scenario: Validate the observed shape, not an annotation

- **WHEN** an asynchronous schema transforms a text column into a domain value or rejects the second row
- **THEN** consumers see the transformed type on success; a rejection identifies the row and field without returning a partial array or logging the payload
- **AND** a valid empty result is an empty array, not a missing-column error

### Requirement: Check the result of the original SQL statement

`sql.one` and `sql.one(schema)` SHALL require exactly one returned row, then apply the same raw representation or validator as `sql`. The client SHALL NOT append a limit, repeat the statement, interpret the command verb as proof of safety, or count affected records as returned rows. Validation failure does not roll back an executed statement.

#### Scenario: Zero, one and several returned rows

- **WHEN** a query returns zero, one or multiple rows
- **THEN** absence and multiplicity reject distinctly, and exactly one returns the row, not an array; a caller-written `LIMIT 1` makes no assertion about omitted rows

#### Scenario: Affected rows are not returned rows

- **WHEN** an explicit statement affects one row without returning any
- **THEN** the ordinary tag resolves to an empty list and `sql.one` reports zero returned rows, even though the mutation may have succeeded
- **AND** for a supported statement returning a row, `sql.one` checks that row without issuing a second write
