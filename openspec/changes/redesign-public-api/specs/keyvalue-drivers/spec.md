# Proposed 1.0 delta: resource binding and duration units only ([D09, D13](../../plan.md), ADR 0013)

## MODIFIED Requirements

### Requirement: Offer a typed client on owned resources only

An owned key-value resource SHALL retain its typed client, including `get`, `set`, `delete`, `exists` and `count`, without adding a schema, pipeline or new command family here. Public expiration durations SHALL be milliseconds (`ttlMs` on `set` and millisecond remaining lifetimes where supported). Missing keys and keys without expiry SHALL remain distinguishable. No implicit client SHALL be offered by a borrowed resource.

#### Scenario: Write and read a key with a lifetime

- **WHEN** a test sets a key with `ttlMs: 1500` on a millisecond-capable store
- **THEN** it receives a 1500 ms lifetime, not 1500 seconds or a rounded whole-second TTL, and values travel as data, never command text

#### Scenario: Bind a client to a borrowed store

- **WHEN** a caller requests an implicit store client on `external()`
- **THEN** the environment reports that the resource does not offer that capability

## ADDED Requirements

### Requirement: Obtain the key-value client from the resource capability

An owned store declaration with a driver SHALL expose that capability through the generic binding without a per-technology overload and open its client connection on demand, separate from readiness. Server choice SHALL NOT imply a capability the driver does not implement.

#### Scenario: Use only an endpoint

- **WHEN** a service uses the URL of a Redis, Valkey or Dragonfly binding without a test invoking the store client
- **THEN** the reference resolves and no unused client connection is opened for the test

#### Scenario: Use the store in a private scope

- **WHEN** a test invokes a supported operation on its fresh store
- **THEN** the client uses that instance, closes its connection before the instance and is not inherited by a borrowed replacement
