---
'tinfra': minor
---

A client factory can state `scoped(client, { signal })` to give every test its own view of a client
that is made once. The signal aborts when the test ends, fails, times out or is cancelled.

`http.bind` and `http.bindGenerated` use it: when a test ends, its pending calls on a shared client
are now cancelled, and other tests keep theirs.
