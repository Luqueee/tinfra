---
'tinfra': minor
---

- `lq.run({ needs }, async ({ use }) => …)` acquires `needs` and what they need, runs the callback and always releases everything afterwards (success, throw, abort, SIGINT or SIGTERM), returning the callback's value. `lq.up({ needs })` keeps the stack alive for interactive sessions and returns `{ use, stop }` with an idempotent `stop()` and `await using` support. Both use the same typed `use` as tests without `needs`, so scripts such as benchmarks need no test runner.
