## MODIFIED Requirements

### Requirement: Implement a key-value driver as a specification

A key-value technology SHALL be supplied as a specification of Promise operations: `connect`, `close`, `get`, `set`, `delete`, `exists`, `scan`, `ttl` and, only with numbered databases, `select`. Tinfra SHALL validate every argument once, in the client, before any driver call, close each connection once, and run everything that needs lifecycle with Effect inside the core. No Effect type SHALL appear in an exported signature, and `AbortSignal` SHALL only be given to `connect`.

#### Scenario: Use a driver that is not Redis

- **WHEN** a test binds a resource whose driver is an in-memory implementation of the specification
- **THEN** `get`, `set`, `delete`, `exists`, `count`, `keys`, `ttl` and `database` behave as they do for Redis, with no change in the client or the runner

#### Scenario: Close once

- **WHEN** a connection is disposed several times
- **THEN** the specification's `close` runs once

### Requirement: Offer a typed client on owned resources only

A resource Tinfra starts that holds keys SHALL offer `client`, with `get(key)` returning `string | undefined`, `set(key, value, { ttlSeconds? })`, `delete(key)`, `exists(key)`, `count(pattern?)`, `keys(pattern?, { limit? })`, `ttl(key)` and `database(n)`, plus the publish/subscribe commands of their own requirement. The client SHALL offer no command outside that list, no schema and no pipeline, and SHALL be unavailable on borrowed resources such as `external()`.

#### Scenario: Write and read a key with a lifetime

- **WHEN** a test sets a key with `ttlSeconds` and reads it
- **THEN** the value is returned, the key expires after the lifetime, and values travel as data, never as command text

#### Scenario: Bind a client to a borrowed store

- **WHEN** a caller asks for a client of an `external()` resource
- **THEN** the environment reports that the resource offers no client

## ADDED Requirements

### Requirement: List keys within a bound

`keys(pattern?, { limit? })` SHALL return at most `limit` keys that match the glob pattern, in the store's own order; `limit` is a whole number of at least 1 and is 1000 by default. The pattern SHALL be validated as `count` validates it, and the driver SHALL stop reading once it has `limit` keys, so no call loads an unbounded scan.

#### Scenario: List with a limit

- **WHEN** a test calls `keys('session:*', { limit: 2 })` on a store with three matching keys
- **THEN** it receives two of them

#### Scenario: Reject an invalid bound

- **WHEN** a test passes a pattern that is not a string or a `limit` below 1
- **THEN** the call rejects before the driver is called

### Requirement: Report the lifetime of a key

`ttl(key)` SHALL return the whole seconds left, `null` when the key exists without a lifetime and `undefined` when the key does not exist, matching `get` returning `undefined` for a missing key. A driver SHALL answer the seconds left, `-1` for no lifetime and `-2` for no key, and the client alone SHALL give those two values their meaning.

#### Scenario: Tell a key without a lifetime from a missing key

- **WHEN** a test asks `ttl` of a key set with `ttlSeconds`, of a key set without it and of a key that does not exist
- **THEN** it receives the seconds left, `null` and `undefined`

### Requirement: Select a logical database

`database(n)` SHALL return a client for numbered logical database `n` (a whole number of at least 0) of the same store, over a connection of its own that its parent client also closes when disposed; the parent keeps its own database. It SHALL reject, saying why, when `n` is invalid, when the store refuses it, or when the technology has no numbered databases, and it SHALL leave no connection open when it rejects.

#### Scenario: Read several logical databases at once

- **WHEN** a test calls `client.database(1)` and `client.database(2)` and writes the same key through each
- **THEN** each client reads only its own value, the original client keeps its database, and disposing the original closes all of them once

#### Scenario: Select a database the store cannot provide

- **WHEN** a test calls `database(n)` with an invalid number, a number the store refuses, or on a technology without numbered databases
- **THEN** the call rejects with a message that says why and no connection stays open
