---
'tinfra': minor
---

Tests with `survives()` that pass today can fail after this update, unless the scenario says `allowCrashes: true`. With two clients at once, a status of 500 or more, a closed connection or a thrown error with such a `response` now breaks the attempt, also when `check` holds. A small change that makes `run` throw an error with a status of 500 or more, such as `HttpStatusError`, now breaks too, and `allowCrashes` does not change that. Attempts with a broken call are as before.
