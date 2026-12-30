# Never cut `keys` silently

`keys(pattern, { limit })` returned the first `limit` keys (1000 by default) without saying more matched, so a caller that listed a large keyspace saw a partial answer as if it were whole. The client now reads one key more than `limit` and fails with an error coded `keys_truncated` when it was there; `partial: true` opts in to the first `limit` keys.

This changes the behavior of existing calls that matched more than `limit` keys: they now throw. Every such call was already returning an incomplete list, and the error names the three ways out (narrower pattern, higher `limit`, `partial: true`). The return type and every call that matches `limit` keys or fewer are unchanged. Alternatives considered: an extra property on the array (invisible to `for...of`, spreads and `toEqual`, so the cut would stay silent for most callers) and `partial` alone as an opt-in warning (does not remove the silent cut).

## Phase 1 — Fail on truncation

- [x] Read `limit + 1` keys and fail with `keys_truncated` unless `partial: true`; validate `partial`.
- [x] Tests: client (cut, exact limit, partial, invalid `partial`) and the distribution consumer (runtime and types).
- [x] Document the option and the code (model, storage guide), regenerate the API report.
