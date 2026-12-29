# Proposed 1.0 delta: document bindings ([D02, D09](../../plan.md), TINFRA-SPECIFICATION §§7, 9, 11)

## MODIFIED Requirements

### Requirement: Offer a typed document client on owned resources only

An owned document resource configured with a database and optional collection schemas SHALL expose a typed `client` through the common binding capability: `get(collection, filter)`, `find(collection, filter?)`, `count(collection, filter?)` and `insert(collection, document)`. It SHALL expose no update, delete, aggregation or query operator and no implicit document client on a borrowed resource.

#### Scenario: Bind a client to a borrowed database

- **WHEN** a caller asks for a resource-provided document client on `external()`
- **THEN** the environment reports that it offers no such client rather than inventing credentials, capabilities or ownership

#### Scenario: A collection schema reaches the bound client

- **WHEN** a document resource declares a database and collection schema requiring a string field and an author attempts to insert a number there
- **THEN** the common binding infers the client from the resource and type checking and runtime validation protect the same field

#### Scenario: Insert and read back

- **WHEN** a test inserts a valid document without an `_id` into a configured collection
- **THEN** it gets the stored document with a string `_id`, and `find` with that string returns it with the collection's inferred output type
