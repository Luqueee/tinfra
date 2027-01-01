---
'tinfra': minor
---

`network()` now passes calls on as they arrive instead of holding each body in memory: large files,
server-sent events, `Expect: 100-continue`, trailers, early replies and abandoned uploads behave as
they do without the proxy. While `survives` runs, calls are still read whole.

WebSocket and other upgrades now get status 501, and HTTP/2 connections are closed, without calling
the service. The survival report lists what was refused. A lost reply is only reported when the
service really gave one.
