# Proposed 1.0 delta: migration coordination only ([D11](../../plan.md), ADR 0013, TINFRA-SPECIFICATION §§7, 11)

## MODIFIED Requirements

### Requirement: Run configured migrations before introspection

Introspection SHALL share the acquisition's preparation decision for the actual target. On a newly provisioned disposable target, run a configured migration once with `DATABASE_URL` before reading. Never run it again merely because the caller is introspecting. A borrowed target with a migration SHALL be rejected before invocation, including in check mode. Retained data SHALL NOT be migrated implicitly.

#### Scenario: Migration fails

- **WHEN** a configured migration fails
- **THEN** introspection stops without claiming a successful read or replacing the schema artifact; the original failure is preserved and the owned target is released

#### Scenario: A migration already ran on startup

- **WHEN** startup and introspection refer to the same effective database during one operation
- **THEN** a counting migration records one invocation on that database, not one from each lifecycle hook

#### Scenario: Borrowed target

- **WHEN** the selected schema source is borrowed and has a migration, with or without `--check`
- **THEN** the command asks the caller to prepare it outside Tinfra and remove the migration; no migration is started
- **AND** without a migration, an otherwise eligible borrowed source remains readable without being adopted

### Requirement: Keep introspection explicit

Schema reading SHALL remain separate from static generation. A permitted migration runs as a program and argument array with `DATABASE_URL`. Check mode compares the rendered output without writing it. Check mode SHALL NOT authorize running a command on retained data. It may still prepare an explicitly selected new disposable target. This changes neither schema content nor the data query API.

#### Scenario: Check with a configured migration

- **WHEN** the caller runs explicit introspection in check mode on a new disposable target with a configured migration
- **THEN** preparation still occurs once before reading and no generated schema file is written

#### Scenario: Check would mutate retained storage

- **WHEN** checking a persistent database would require a migration
- **THEN** Tinfra refuses rather than mutating it, silently skipping required preparation or claiming the existing schema is current

#### Scenario: Static checks do not migrate

- **WHEN** project generation or its offline drift check runs
- **THEN** no database is acquired, migrated or introspected as a side effect
