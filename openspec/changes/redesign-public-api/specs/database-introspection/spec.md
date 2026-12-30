# Proposed 1.0 delta: catalog, preparation and generated types ([D11, D14–D15](../../plan.md), ADR 0013, TINFRA-SPECIFICATION §§7, 11, 14)

## MODIFIED Requirements

### Requirement: Render and check database schemas

Introspection SHALL render one deterministic `schema.ts` value per selected database, usable for both runtime checks and inferred types. A missing or stale generated file SHALL NOT prevent loading the configuration to introspect or regenerate it. `--check` SHALL compare without writing, identify missing output or semantic drift and never execute a stale generated file to compare it.

#### Scenario: Start from a clean clone

- **WHEN** a configured project refers to its generated database schema, the output directory is absent and the user explicitly introspects `db` twice
- **THEN** the first run creates the schema at the configured root without editing configuration, the second yields identical bytes for the same catalog, and the typed consumer works after generation
- **AND** a test requesting the missing generated schema before generation receives a targeted diagnostic, not an implicit migration or an untyped fallback

#### Scenario: Detect schema drift

- **WHEN** columns are added, removed or change type, nullability, default, generated status or primary-key order
- **THEN** check mode fails with affected tables, columns and differences, without row data or file changes; explicit regeneration works with the same configuration
- **AND** malformed or incompatible old output is reported as such, not imported or used to preclude regeneration

#### Scenario: Missing output in check mode

- **WHEN** the configured output is missing during the live introspection check
- **THEN** it reports the missing path without creating it, distinct from an offline generation check or a failed connection

### Requirement: Limit database introspection and query behavior

The driver catalog SHALL retain columns, their actual runtime representation, nullability, default and always-generated flags and ordered primary keys. `Row`, `Insert`, key and equality filter types SHALL derive from that value. The schema-aware client SHALL support `get`, `first`, `one`, `find`, `count` and `insert` where applicable, without inferring relationships, parsing migrations or treating tagged SQL as a generated query.

#### Scenario: Read a PostgreSQL schema

- **WHEN** introspection reads a table with a composite primary key, nullable columns, defaults and computed columns
- **THEN** its output preserves the declared key order, required and optional insert fields, non-writable generated columns and nullable read types
- **AND** JSON and byte columns are not offered as equality filters; an invalid stored row reports probable drift without exposing its values

#### Scenario: Preserve precision across drivers

- **WHEN** a PostgreSQL or MySQL driver returns a large integer or high-precision decimal as text
- **THEN** the generated type and row validation preserve the exact string, not a rounded JavaScript number; unsupported conversions are rejected

#### Scenario: Cancel a schema read

- **WHEN** introspection is cancelled while opening a connection
- **THEN** the driver releases the connection and reports cancellation without replacing the schema

### Requirement: Run configured migrations before introspection

Introspection SHALL share the acquisition's preparation decision for the actual target. On a new disposable target it runs a configured migration once with `DATABASE_URL` before reading. It SHALL NOT run one on retained or uncertain data, with or without `--check` and whatever `history` says: such a target with a migration, like a borrowed one, SHALL be rejected before anything runs.

#### Scenario: Migration fails

- **WHEN** a configured migration fails
- **THEN** introspection stops without claiming a successful read or replacing the schema artifact; the original failure is preserved and the owned target is released

#### Scenario: A migration already ran on startup

- **WHEN** startup and introspection refer to the same effective database during one operation
- **THEN** a counting migration records one invocation on that database, not one from each lifecycle hook

#### Scenario: The database is borrowed

- **WHEN** the selected schema source is borrowed and has a migration, with or without `--check`
- **THEN** the command rejects, asking the caller to migrate the database first, outside Tinfra, and to remove the migration; no migration is started

#### Scenario: A borrowed database without a migration

- **WHEN** an otherwise eligible borrowed schema source has no migration
- **THEN** introspection reads its schema without adopting it

#### Scenario: Retained data with a migrator

- **WHEN** an owned retained database declares `history: 'migrator'` and the caller introspects it, with or without `--check`
- **THEN** the command rejects before acquiring it, runs no migration and tells the caller to introspect a disposable target

### Requirement: Keep introspection explicit

Schema reading SHALL remain separate from static generation. A permitted migration of an owned disposable resource runs as a program and argument array with `DATABASE_URL`. Check mode compares the rendered output without writing it, and may prepare an explicitly selected new disposable target. Introspection in any mode SHALL NOT run a command on retained data.

#### Scenario: Check with a configured migration

- **WHEN** the caller runs explicit introspection of an owned resource in check mode on a new disposable target with a configured migration
- **THEN** preparation still occurs once before reading and no generated schema file is written

#### Scenario: Check would mutate retained storage

- **WHEN** the checked database is persistent and declares a migration
- **THEN** Tinfra refuses rather than mutating it, silently skipping required preparation or claiming the existing schema is current

#### Scenario: Static checks do not migrate

- **WHEN** project generation or its offline drift check runs
- **THEN** no database is acquired, migrated or introspected as a side effect
