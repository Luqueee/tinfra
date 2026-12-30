# Run a project outside a test runner

Its requirements are already in `openspec/specs/environment-lifecycle`, corrected against the code (2026-12-30). When the last task closes, archive this change without syncing its delta again.

Scripts (benchmarks, interactive sessions) need the resources of a project without declaring tests. `run` and `up` reuse the on-demand acquisition of a test without `needs`: no second acquisition path.

## Phase 1 — `Tinfra.run` and `Tinfra.up`

- [x] `run({ needs, signal? }, fn)` returns what `fn` returns and releases on success, throw, abort, SIGINT and SIGTERM.
- [x] `up({ needs, signal? })` returns `{ use, stop, [Symbol.asyncDispose] }`; `stop` is idempotent.
- [x] Document both in the package README; tests for needs-only acquisition, return value, release on success and throw, abort, `up` with dispose and repeated `stop`.
- [ ] Public surface: `run`, `up`, `StackOptions`, `StackUse`, `StackHandle`, `UseBindings`. Needs maintainer approval for the API report.
