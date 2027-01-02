---
'tinfra': patch
---

`atOnce` judges a `Response` that an operation throws by its status, so a 500 or more is a crash. A call that a typed client says got no response is also a crash, not a refusal.
