---
'tinfra': minor
'@tinfra/cli': minor
---

- `tinfra test --runner=bun:test` runs the test files with `bun test --isolate`, and `t.test(bunTest)` from the new `tinfra/bun-test` subpath declares them. It supports `needs`, inferred needs, `use` and Bun's own test options (`timeout`, `retry`, `repeats`). It fails before starting anything when `bun` is not on the `PATH`.
