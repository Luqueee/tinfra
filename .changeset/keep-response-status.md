---
'tinfra': patch
---

`atOnce` and the checks now recognize HTTP 500 responses even when the client's `response` getter stops returning the response after its body is read. A server crash can no longer look like a successful operation in that case.
