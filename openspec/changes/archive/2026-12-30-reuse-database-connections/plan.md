# Reuse one connection per logical database

Every `client.database(n)` opened a new connection. Measured against Redis 7 (`INFO clients`): 1 connection for the client, 21 after 20 calls to `database(1)` (22 with the observer); all were closed when the client was disposed, so nothing leaked, but a loop or a helper that calls `database(n)` per operation held one connection per call until the end of the session. The client now keeps one derived client per database number while it is open: after 20 calls the same measure shows 2 connections for the client and database 1.

Each `database(n)` call returns its own handle over the shared connection. Disposing a handle releases only that caller; the connection closes when the last handle is disposed, and the next `database(n)` then opens a fresh one. The first version returned one client for all callers, so a helper that opened and disposed `database(6)` closed it under every other holder (the Kena labs sweeps failed with `Connection is closed`). The return type and everything else are unchanged.

## Phase 1 — Share the connection

- [x] `database(n)` returns the open client of that number, concurrent calls included; a failed open is not kept.
- [x] Disposing the client closes every derived client once; disposing a handle releases that caller, and the last one closes the connection and removes it from its parent.
- [x] Test with the memory driver (connection and close counts), documented on `database` and in the storage guide, API report regenerated.
