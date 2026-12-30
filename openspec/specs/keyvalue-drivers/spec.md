# keyvalue-drivers Specification

## Purpose

Define how a key-value store plugs into Tinfra, as a family of adapters beside the relational one: one specification that every driver implements, the operations of the typed client, the lifecycle the core owns, and the strict shape every driver folder has. One driver serves every server that speaks its protocol. Applicable: [ADR 0013](../../../docs/decisions/0013-infrastructure-importers-and-database-types.md), the `relational-drivers` capability and "Generalize, do not specialize" in `AGENTS.md`.

## Requirements

### Requirement: Implement a key-value driver as a specification

A key-value technology SHALL be a specification of Promise operations: `connect`, `close`, `get`, `set`, `delete`, `exists`, `scan` and `ttl`, plus the optional `select`, `publish`, `channels` and `subscribe`. Tinfra SHALL validate every argument once, in the client, before any driver call, close each connection once, and run lifecycle with Effect inside the core. No Effect type SHALL appear in an exported signature, and only `connect` SHALL receive an `AbortSignal`.

#### Scenario: Use a driver that is not Redis

- **WHEN** a test binds a resource whose driver is an in-memory implementation of the specification
- **THEN** `get`, `set`, `delete`, `exists`, `count`, `keys`, `ttl` and `database` behave as they do for Redis, with no change in the client or the runner

#### Scenario: Close once

- **WHEN** a connection is disposed several times
- **THEN** the specification's `close` runs once

### Requirement: Serve every server that speaks a protocol with one driver

A driver SHALL be named for the protocol or capability it speaks, never for one server, so a resource of any compatible server (Redis, Valkey, Dragonfly) takes the same driver as a value and differs only in image, port and readiness. The conformance suite SHALL run against more than one server for the same driver.

#### Scenario: Run one driver against two servers

- **WHEN** the driver's conformance test starts a Redis and a Dragonfly container
- **THEN** the same driver passes the same suite on both with no server-specific branch

### Requirement: Offer a typed client on owned resources only

A resource Tinfra starts that holds keys SHALL offer `client`, with `get(key)` returning `string | undefined`, `set(key, value, { ttlSeconds? })`, `delete(key)`, `exists(key)`, `count(pattern?)`, `keys(pattern?, { limit?, partial? })`, `ttl(key)` and `database(n)`, plus the publish/subscribe commands of their own requirement. The client SHALL offer no command outside that list, no schema and no pipeline, and SHALL be unavailable on borrowed resources such as `external()`.

#### Scenario: Write and read a key with a lifetime

- **WHEN** a test sets a key with `ttlSeconds` and reads it
- **THEN** the value is returned, the key expires after the lifetime, and values travel as data, never as command text

#### Scenario: Bind a client to a borrowed store

- **WHEN** a caller asks for a client of an `external()` resource
- **THEN** the environment reports that the resource offers no client

### Requirement: Publish and subscribe on a store that supports it

The client SHALL offer `publish(channel, message)` (the number of subscribers that received it), `channels(pattern?)` and `subscribe(channels)`, which accepts names and glob patterns and resolves only once the store confirms. A driver without publish/subscribe SHALL make these calls fail saying so, and the conformance suite SHALL check them unless told the technology has none.

#### Scenario: Subscribe, then publish

- **WHEN** a test subscribes to a channel and a pattern and then publishes to both
- **THEN** each publish reports one subscriber and the messages arrive in order with their channel

#### Scenario: Nobody is listening

- **WHEN** a message is published to a channel without subscribers
- **THEN** the call returns 0 and the message is not kept

#### Scenario: Dispose

- **WHEN** a subscription or its client is disposed while a reader waits
- **THEN** the iteration ends and the subscriber's connection closes once

#### Scenario: A store without publish/subscribe

- **WHEN** a driver defines none of them and the client is asked to publish
- **THEN** the call fails with a message that the store does not support publish/subscribe

### Requirement: Bound a subscription

A subscription SHALL be read once with `for await`, end when it or its client is disposed, and fail a reader that falls 10 000 messages behind. Arguments of publish and subscribe SHALL be checked before the driver.

#### Scenario: A reader falls behind

- **WHEN** more than 10 000 messages arrive before the reader takes any
- **THEN** the next read fails instead of the queue growing

### Requirement: Keep the key-value family's shape

Each key-value driver folder SHALL contain exactly `index.ts`, `driver.ts`, `errors.ts` and, when it loads a client library lazily, `loader.ts`, with tests mirrored under `test/infrastructure/drivers/<driver>/` and a mandatory `conformance.test.ts` that runs the shared suite against real servers. The architecture check SHALL tell the two families apart by their declared family, and a relational driver SHALL still need its dialect and catalog.

#### Scenario: Add a file that is not part of the shape

- **WHEN** a key-value driver folder contains a file with another name
- **THEN** `bun run check:architecture` fails naming the folder, the file and the allowed names

### Requirement: List keys within a bound

`keys(pattern?, { limit?, partial? })` SHALL never return more than `limit` keys that match the glob pattern, in the store's own order; `limit` is a whole number of at least 1 and is 1000 by default. The pattern SHALL be validated as `count` validates it. The client SHALL ask the driver for at most `limit + 1` keys, and the driver SHALL return no more and stop scanning after the page that completes them, so no `keys` call loads an unbounded scan.

#### Scenario: List with a limit

- **WHEN** a test calls `keys('session:*', { limit: 2, partial: true })` on a store with three matching keys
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

### Requirement: List keys without silently cutting the result

The client's `keys(pattern?, { limit?, partial? })` SHALL return every key that matches when there are at most `limit` of them (1000 by default). When more match, it SHALL fail with an error coded `keys_truncated` unless `partial` is `true`, in which case it SHALL return the first `limit` keys. It SHALL reject a `limit` that is not a whole number of at least 1 and a `partial` that is not a boolean before the driver is called.

#### Scenario: More keys match than the limit

- **WHEN** a caller lists a pattern with three matches and `limit: 2`
- **THEN** the call fails with code `keys_truncated`

#### Scenario: The caller accepts a partial result

- **WHEN** the same call passes `partial: true`
- **THEN** it returns two keys

#### Scenario: Exactly the limit

- **WHEN** the pattern has exactly `limit` matches
- **THEN** all of them are returned and nothing fails

### Requirement: Open one connection per logical database

The client's `database(n)` SHALL share one connection among every call with the same number while any of them is open, concurrent calls included, so N calls hold one connection. Each call SHALL return its own handle: disposing it SHALL release only that caller, and the connection SHALL close when the last handle is disposed, so the next `database(n)` opens a new one. A failed call SHALL NOT be kept. Disposing a client SHALL close every client it derived.

#### Scenario: Repeated calls share a connection

- **WHEN** a caller asks for database 1 three times, even concurrently
- **THEN** each call returns its own handle and the driver opened one connection for them

#### Scenario: Everything closes with the client

- **WHEN** the client is disposed after using databases 1 and 2
- **THEN** every connection it opened is closed

#### Scenario: One caller's dispose does not close the others

- **WHEN** two callers hold database 1 and one of them disposes its client
- **THEN** the other keeps working on the same connection

#### Scenario: A released database is reopened

- **WHEN** every caller of database 1 has disposed its client and database 1 is asked for again
- **THEN** a new connection is opened and works
