---
'tinfra': minor
---

Databases now declare their data on the resource, and tests get the typed data client without asking for it.

Breaking changes:

- `bind(..., { schema })` is now `postgres({ schema })` or `mysql({ schema })`, and `bind(..., { documents })` is now `mongo({ database, collections })`. Passing the old options is a type error; at runtime they are ignored.
- Every `postgres()` and `mysql()` gives tests a `client`: `client.sql`, plus the tables of `schema` when declared. `mongo()` gives one only with `database`. A borrowed resource gives none.
- SQL: tables add `first` (with a primary key) and `one`. `relationalClient(driver, outputs, { schema, signal })` replaces the schema argument, needs a `signal`, and adds `sql` when the driver supports it.
- Documents: `get(collection, filter)` is gone. Use `get(collection, id)`, `first` or `one`. A generated `_id` stays an `ObjectId`; a string with the same digits no longer matches it. Collections you declare are the only names the type accepts. A schema's output has to describe the stored document.
- Drivers: `DocumentDriver` is the port with exact identity (`identity`, `ordered`, `newIdentity`, `identifies`, optional `stored`). The old `prepare` port and hex-string identities are removed. `documentClient` needs a `signal`.
- `documentSource`, `DocumentSource` and `SchemaSource.client` are removed. A hand-written resource offers a data client with `dataClient`.
- Key-value stores: `store: true` is gone. `redis()`, `valkey()` and `dragonfly()`, and a component resource with a `keyValueDriver`, give tests a `client` by default. `Resource.store`, `KeyValueSource` and `drivers.keyValueSource` are removed.
- A data client connects when a test first uses it, so a binding nobody reads through loads no database library and opens no connection. A server that refuses the connection now fails that first call, not `start`, and the next call connects again.
- Tests that share a server share one connection, and each test has its own view of the client: when it ends, what it still waits for is rejected and its subscriptions and `database(n)` clients are closed. A command already sent may still run.

Also:

- `tinfra introspect` works in a clean clone: the configuration may import the schema it has not generated yet.
- `tinfra introspect` writes under the project's `output` root, and `--check` lists what differs per table. `introspectProject` returns it in `changes`.
- `tinfra/resources` exports `ObjectId`, so a project that emits declarations no longer fails on a MongoDB client.
