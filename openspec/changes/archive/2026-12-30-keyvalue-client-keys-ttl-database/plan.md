# Extend the key-value client with keys, ttl and logical databases

The maintainer approved three additions to the typed key-value client and nothing else: tests that inspect a real store (the `labs` project reads several numbered Redis databases with a hand-written client) need to list keys, read lifetimes and choose a database. Hashes, sets, `type`, pipelines and raw commands stay out of scope.

## Phase 1 — Port and client

- [x] `KeyValueConnection.scan(pattern, limit?)` and the spec's `scan` stop reading at `limit`; the client's `keys(pattern?, { limit? })` always passes one (default 1000), so a test never loads an unbounded scan. `count` keeps scanning without one.
- [x] `ttl` of the port now answers the raw `-1` (no lifetime) and `-2` (no key) of the RESP convention and the Redis driver forwards the server's reply; the client maps them in one place to `null` (exists, never expires) and `undefined` (does not exist), coherent with `get`. Before, both collapsed to `undefined`.
- [x] Database selection is a derived client, `client.database(n)`, over an optional `select(database)` on the connection and the spec: a test needs several databases at once, which one `database` option on the binding cannot give, and the derived client needs no new binding option, source or resource output. Each derived client opens its own connection (one connection cannot serve two databases), registered with its parent so one `await using` closes everything. A technology without `select` makes `database` reject with `This store has no numbered databases`; a number the server refuses (Redis `SELECT`) rejects with the server's message and closes the connection that was opened for it.
- [x] Validate pattern, `limit` (whole number of at least 1) and database (whole number of at least 0) once in the client before any driver call. The upper bound is the server's, so the client does not guess it.
- [x] `KeyValueClient` and `KeyValueSource` move to `runtime/databases/keyvalue/model.ts` to keep `databases/model.ts` under the lint line limit; they are exported from the same places.

## Phase 2 — Proof and docs

- [x] Conformance: `scan` limit, the `-1`/`-2` lifetimes and numbered databases (`databases: false` skips them for a technology without), run by the in-memory drivers and by Redis, Valkey and Dragonfly in Docker.
- [x] Unit tests for each operation, invalid arguments, several databases at once, one close and rejection without numbered databases.
- [x] Public surface (needs maintainer approval for the API report, given in the request): `KeyValueClient.keys`, `.ttl`, `.database`; `KeyValueConnection.scan(…, limit?)`, `.ttl` returning `number`, `.select?`; `KeyValueDriverSpec.scan(…, limit?)`, `.ttl` returning `number`, `.select?`; `KeyValueConformanceOptions.databases`. No new exported name.
- [x] Document it in the storage guide; the API report and the distribution consumer cover the new members.

## Open questions

- `keys` does not say whether the result was cut at `limit`; callers that must know ask for a higher limit or a narrower pattern.
