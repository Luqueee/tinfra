---
'tinfra': minor
---

Tests with `atOnce()` that pass today can fail after this update, because a crash now fails the test unless the scenario has `allowCrashes: true`. A crash is a status of 500 or more, returned or in the `response` of a thrown error, or a `TypeError`, which `fetch` throws when there is no answer. Before, a crash passed when the result was what one order leaves. Now `atOnce()` rejects with `operation_crashed`, and the message says which operation crashed and how often.
