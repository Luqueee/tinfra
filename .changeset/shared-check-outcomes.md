---
tinfra: patch
---

`atOnce` and `net.survives` read answers the same way. A `Response` that an operation throws is judged by its status, so a 500 or more is a crash. A call that a typed client says got no response is also a crash, not a refusal.
