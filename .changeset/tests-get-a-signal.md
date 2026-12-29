---
'tinfra': minor
---

Tests declared with `t.test(runner)` get a `signal` in their second argument: `async ({ api }, { signal }) => …`. It aborts when the runner stops the test, so you can pass it to `fetch`, `atOnce()` or `survives()`. With `bun:test` it aborts when the `timeout` of that test passes.
