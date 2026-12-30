# Specification Delta

## MODIFIED Requirements

### Requirement: Keep technologies out of the core and the container package

Under the proposed consolidation, the environment core and container engine SHALL NOT import a database client library. Containerized resources SHALL use a database driver supplied as a value through the existing driver port. Importing the resource and database capabilities from `tinfra/resources` SHALL load no optional database client library until a driver connects.

#### Scenario: Import without the client library

- **WHEN** a project that does not install `pg` imports the resource and database capabilities from `tinfra/resources`
- **THEN** the import succeeds and a missing library is reported only when a PostgreSQL driver connects, naming the library to install
