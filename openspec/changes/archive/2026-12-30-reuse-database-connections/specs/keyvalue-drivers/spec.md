## ADDED Requirements

### Requirement: Open one connection per logical database

The client's `database(n)` SHALL share one connection among every call with the same number while any of them is open, concurrent calls included, so N calls hold one connection. Each call SHALL return its own handle: disposing it SHALL release only that caller, and the connection SHALL close when the last handle is disposed, so the next `database(n)` opens a new one. A failed call SHALL NOT be kept. Disposing a client SHALL close every client it derived.

#### Scenario: Repeated calls share a connection

- **WHEN** a caller asks for database 1 three times, even concurrently
- **THEN** the same client is returned and the driver opened one connection for it

#### Scenario: Everything closes with the client

- **WHEN** the client is disposed after using databases 1 and 2
- **THEN** every connection it opened is closed

#### Scenario: One caller's dispose does not close the others

- **WHEN** two callers hold database 1 and one of them disposes its client
- **THEN** the other keeps working on the same connection

#### Scenario: A released database is reopened

- **WHEN** every caller of database 1 has disposed its client and database 1 is asked for again
- **THEN** a new connection is opened and works
