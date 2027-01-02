---
'tinfra': minor
---

`network()` now passes calls on as they arrive instead of holding each body in memory: large files,
server-sent events, `Expect: 100-continue`, trailers, early replies and abandoned uploads behave as
they do without the proxy.

WebSocket and other upgrades now get status 501, and HTTP/2 connections are closed, without calling
the service. If everything else holds, a check that meets one ends `incomplete` and names it. A lost
reply is only reported when the service really gave one.
