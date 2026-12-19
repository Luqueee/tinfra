---
'tinfra': minor
'@tinfra/cli': minor
---

- `tinfra test --runner=bun` runs the test files with `bun test`, and `lq.test(bunTest)` from the new `tinfra/bun` subpath declares them. It supports `needs`, `inferNeeds`, `use`, per-file sessions and `--logs`/`--redact` like the other runners; Bun's own `timeout`, `retry` and `repeats` go next to `needs`.
