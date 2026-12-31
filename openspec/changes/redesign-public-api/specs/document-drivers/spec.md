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

With `collections`, names SHALL be the declared keys, with no fallback to dynamic storage; inserts infer schema input, reads infer output plus the stored identity, and filters suggest only comparable fields. An insert SHALL store the output, defaults included, and SHALL be refused before writing when validating that output again changes or rejects it. Each read SHALL validate the stored form once. Without `collections`, plain documents remain available without invented types.

#### Scenario: Reject typos instead of creating a new collection

- **WHEN** only `users` is declared with numeric `age` and nested `profile`
- **THEN** `usres`, a misspelled field in a filter literal, a string for `age` and a nested `profile` predicate fail type checking; a dynamic undeclared collection fails before dispatch, including on insert
- **AND** with no collection map a valid dynamic name still works, subject to the same operator checks

#### Scenario: A document that does not match

- **WHEN** the input or a stored document fails synchronous or asynchronous validation
- **THEN** the error identifies the collection and issues without disclosing values; invalid input is not inserted and invalid output does not silently disappear from the result

#### Scenario: A schema with defaults

- **WHEN** a caller inserts a document that lacks a field with a default
- **THEN** the default is stored, and the insert, `get` and `find` all return the same value

#### Scenario: A schema that cannot validate what it stores

- **WHEN** the schema adds one to a number, or turns a number into a string, on every validation
- **THEN** the insert rejects before writing, names the collection and says that its schema has to describe the stored document; the collection is unchanged

#### Scenario: A schema changes a document in place

- **WHEN** a schema increments a nested field on each validation and returns the same object it received
- **THEN** Tinfra compares independent snapshots taken before and after the second validation, checks the typed result too, detects the change and writes nothing
- **AND** for fields copied by `structuredClone`, including enumerable getters on plain objects, each snapshot captures the value at that point rather than evaluating both copies after validation
- **AND** the schema and driver receive the original values, not the snapshots; the comparison does not inspect private class state or closed-over variables

#### Scenario: An extra property on a built-in value

- **WHEN** a schema attaches an extra property to an `Error` or a boxed number and `structuredClone` omits that property
- **THEN** the snapshot comparison does not cover changes to that property; a schema that needs it checked must expose it as a document field

#### Scenario: An output that cannot be copied

- **WHEN** a collection schema produces a document containing a function, `structuredClone` rejects it or the independent snapshot fails
- **THEN** the insert fails before writing, without disclosing document values

#### Scenario: The storage codec changes a field before a later read

- **WHEN** a collection schema accepts an input, but rejects the representation the driver predicts for a read
- **THEN** the insert fails before writing, including when a MongoDB schema accepts only `Buffer` and BSON returns `Binary`
- **AND** a schema that accepts both forms can still store the document; the driver does not discard binary subtypes or turn UUIDs into plain buffers

#### Scenario: An otherwise stable schema changes a decoded field

- **WHEN** a schema accepts its own output but increments a field only after the storage codec converts bytes to a binary value
- **THEN** the typed collection checks the validated read result against the predicted stored form before insertion and refuses the change without writing
- **AND** a conversion back to bytes is allowed when the same codec preserves the stored value, including its binary subtype

#### Scenario: The order of fields in an embedded document changes

- **WHEN** repeated validation reverses the fields of an embedded document, including one inside an array
- **THEN** the typed collection and prepared client reject the insert before writing, even if the same names still have the same values
- **AND** a stable normalization of that order is allowed; top-level field order alone does not determine payload equality
- **AND** within a subdocument, the order compared is that of a `Map`'s entries in iteration order, and of a class instance's own enumerable string-keyed fields, not its private ones

### Requirement: Implement a document driver as a port

A document technology SHALL be supplied as a driver whose `connect(outputs, { database, signal })` returns a connection with `find`, `count` and `insert`, which closes once however often it is disposed. A connection failure SHALL NOT include the URL or credentials. A conformance suite, `conformance.document` from `tinfra/adapters`, SHALL check the port for any driver.

#### Scenario: Predict the stored representation without writing

- **WHEN** a driver supplies the optional `prepare(document)` operation
- **THEN** it returns the document to write and an independent `stored` view using its own codec and read options, with the same identity and without writing
- **AND** the schema-checked client validates the read view before dispatch, inserts the prepared document, and returns the validated view only after the driver confirms the write
- **AND** drivers without this operation keep their existing contract, and an insert without a schema needs no such check

#### Scenario: Run the suite against a real server

- **WHEN** the MongoDB driver's conformance test starts a MongoDB container with a root user
- **THEN** the driver passes the same suite as the in-memory driver of the tests

#### Scenario: A schema changes the identity of a prepared document

- **WHEN** a schema returns a different `_id` for the stored view, or mutates that identity in place
- **THEN** the insert fails before writing, including when a numeric identity becomes a string after decoding a binary field
- **AND** the published client compares against the driver's public read representation, including its hexadecimal rendering of MongoDB `ObjectId`; the internal typed client preserves the exact identity

#### Scenario: Validate a prepared write as the server will return it

- **WHEN** a schema depends on field order, applies defaults or changes a value on every validation
- **THEN** the MongoDB preview puts `_id` first as on read, and a prepared insert rejects a transformation that keeps changing its output, without modifying caller data
- **AND** a payload transformation that gives the same stored form under the same identity remains valid, including a binary conversion that preserves the subtype
- **AND** stable defaults and schemas that omit undeclared fields remain supported; drivers without preparation keep their existing contract

#### Scenario: A schema writes to shared memory

- **WHEN** a prepared insert validates a shared buffer or a view backed by shared memory
- **THEN** the schema cannot change the caller's bytes through the copy, whether validation succeeds or fails
- **AND** the internal collection still validates original values, but changing shared bytes during its stability check cannot change the earlier snapshot
- **AND** the copy does not guarantee aliasing between separate `SharedArrayBuffer` objects over one memory, or growth; currently each gets its own copy at a fixed size
- **AND** for a driver without `prepare`, the client makes no copy before validation

#### Scenario: A driver only appears to prepare a write

- **WHEN** the driver defers identity assignment until insertion or shares a nested mutable value between the write and the read view
- **THEN** the document conformance suite rejects it even if simple round trips pass
- **AND** `prepare` remains optional, with both `document` and `stored` required and readonly in its result

## ADDED Requirements

### Requirement: Preserve exact identity through the document port

The driver and typed client SHALL preserve the actual `_id` type on insert and read, independently of object-field stripping by a payload validator. `get` SHALL compare the exact identity, never convert a hexadecimal string to a union of string and BSON candidates. The driver conformance suite SHALL cover round trips and type collisions without exposing a vendor dependency in the core.

#### Scenario: Two distinct identities with the same printed characters

- **WHEN** a MongoDB collection contains a BSON `ObjectId` and a string whose spelling is its hexadecimal rendering
- **THEN** each identity retrieves only its own document; the other's presence does not turn a miss into a hit, and a collection restricted to one identity type rejects the other
- **AND** a supplied input or output schema cannot silently change the stored identity into another representation
