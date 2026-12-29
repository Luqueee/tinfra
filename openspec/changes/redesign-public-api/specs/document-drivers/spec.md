# Proposed 1.0 delta: document identity and typed collections ([D02, D09, D14](../../plan.md), ADR 0020, TINFRA-SPECIFICATION §§7, 9, 11)

## MODIFIED Requirements

### Requirement: Offer a typed document client on owned resources only

An owned document resource configured with a database and optional collection schemas SHALL expose `get(collection, id)`, `first(collection, filter?)`, `one(collection, filter?)`, `find(collection, filter?)`, `count(collection, filter?)` and `insert(collection, document)` subject to driver capabilities. It SHALL expose no update, delete, aggregation or query operator and no implicit document client on a borrowed resource.

#### Scenario: Bind a client to a borrowed database

- **WHEN** a caller asks for a resource-provided document client on `external()`
- **THEN** the environment reports that it offers no such client rather than inventing credentials, capabilities or ownership

#### Scenario: A collection schema reaches the bound client

- **WHEN** a document resource declares a database and collection schema requiring a string field and an author attempts to insert a number there
- **THEN** the common binding infers the client from the resource and type checking and runtime validation protect the same field

#### Scenario: Insert and read back

- **WHEN** a test inserts a valid document without an `_id` into a configured collection
- **THEN** it gets the stored document with its generated `_id`, and `get` with that identity returns it with the collection's inferred output type even when the schema omits `_id`

#### Scenario: First and exactly one answer different questions

- **WHEN** two matching documents are inserted in reverse `_id` order
- **THEN** `first` and the head of `find` agree on the least identity, `count` is two and `one` rejects multiplicity; without matches `get` by absent ID and `first` resolve `undefined`, `find` is empty and `one` rejects absence
- **AND** omitting the filter on `one` considers all documents; a driver without exact identity or total ordering cannot advertise the respective `get` or `first` operation

### Requirement: Check every argument before the driver

A collection SHALL be nonempty, free of `$` and NUL and not start with `system.`. A filter SHALL use equality on nonempty top-level fields, never dotted paths, `$` operators or nested predicates. Values are scalar strings, numbers, booleans or null, except for exact driver-supported identities. Documents SHALL reject top-level `$` fields before and after validation. Identity support SHALL NOT turn untrusted objects into query operators.

#### Scenario: A filter that smuggles an operator

- **WHEN** a caller supplies `$where`, a dotted path or a value such as `{ $gt: 1 }`, including in place of an identity
- **THEN** the call fails before dispatch; an actual supported BSON identity still works without enabling general operator objects

### Requirement: Type and validate collections by Standard Schema

With `collections`, names SHALL be restricted to the declared keys; inserts infer schema input and reads infer validated output plus the stored identity. Equality filters SHALL suggest only comparable fields and their corresponding value types. Without `collections`, valid collection names and plain documents remain available without invented types. Unrecognized declared-mode names SHALL NOT silently fall back to dynamic storage.

#### Scenario: Reject typos instead of creating a new collection

- **WHEN** only `users` is declared with numeric `age` and nested `profile`
- **THEN** `usres`, a misspelled field in a filter literal, a string for `age` and a nested `profile` predicate fail type checking; a dynamic undeclared collection fails before dispatch, including on insert
- **AND** with no collection map a valid dynamic name still works, subject to the same operator checks

#### Scenario: A document that does not match

- **WHEN** the input or a stored document fails synchronous or asynchronous validation
- **THEN** the error identifies the collection and issues without disclosing values; invalid input is not inserted and invalid output does not silently disappear from the result

## ADDED Requirements

### Requirement: Preserve exact identity through the document port

The driver and typed client SHALL preserve the actual `_id` type on insert and read, independently of object-field stripping by a payload validator. `get` SHALL compare the exact identity, never convert a hexadecimal string to a union of string and BSON candidates. The driver conformance suite SHALL cover round trips and type collisions without exposing a vendor dependency in the core.

#### Scenario: Two distinct identities with the same printed characters

- **WHEN** a MongoDB collection contains a BSON `ObjectId` and a string whose spelling is its hexadecimal rendering
- **THEN** each identity retrieves only its own document; the other's presence does not turn a miss into a hit, and a collection restricted to one identity type rejects the other
- **AND** a supplied input or output schema cannot silently change the stored identity into another representation
