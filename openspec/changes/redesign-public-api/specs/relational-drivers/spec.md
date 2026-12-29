# Proposed 1.0 delta: relational drivers ([D01–D02, pending P02](../../plan.md), ADR 0013)

## MODIFIED Requirements

### Requirement: Keep technologies out of the core and the container package

The proposed composition core and container machinery SHALL NOT import concrete database client libraries. Resources SHALL obtain a driver as a value through the relational port. Importing the resource, protocol or adapter catalog and creating a definition SHALL NOT load a database SDK until a selected operation needs a connection.

#### Scenario: Import without the client library

- **WHEN** a consumer imports the catalogs in an environment without a resolvable `pg` implementation
- **THEN** composing a project succeeds without resolving `pg`; an actual PostgreSQL connection identifies the missing SDK, while unrelated clients still work

#### Scenario: A schema is already available

- **WHEN** a consumer associates a generated schema with an owned PostgreSQL binding
- **THEN** the bound client infers the schema's tables, rows and keys without inspecting a live database or connecting merely to obtain the types
