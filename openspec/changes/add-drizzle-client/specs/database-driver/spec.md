# Specification Delta

## ADDED Requirements

### Requirement: Offer an optional Drizzle client factory

A PostgreSQL resource SHALL accept a client factory that creates a Drizzle PostgreSQL database typed from the consumer's schema and disposes its underlying connection when the binding scope closes. The adapter SHALL use the binding's effective URL, including an isolated database URL, and SHALL NOT require Drizzle or postgres when unused. Existing migration commands SHALL remain the migration mechanism. This proposed addition complements ADR 0013 without changing the existing schema-aware driver.

#### Scenario: An isolated test uses Drizzle

- **WHEN** a test binds a migrated PostgreSQL resource with test isolation and the Drizzle client factory
- **THEN** its typed client connects to that test's migrated private database and is closed before the database is dropped

#### Scenario: The adapter is not used

- **WHEN** an application imports Tinfra without installing Drizzle or postgres
- **THEN** the import succeeds without loading those optional dependencies
