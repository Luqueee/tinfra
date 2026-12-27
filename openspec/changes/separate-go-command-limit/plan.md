# Do not count compiling Go dependencies against the analysis limit

The 30 second limit of Go discovery included `go list -export`, which compiles every dependency. With a cold build cache (a CI runner, a Gin application) that alone exceeds it, and discovery failed with `Gin analyzer timed out after 30 seconds`.

## Phase 1 — Separate limits

- [x] `go env` and `go list` get 5 minutes, the worker analysis keeps 30 seconds; a native `analyzer` executable, whose steps cannot be separated, gets the sum.
- [x] Each failure names its step and limit. No public API change and no new option.
- [x] Host tests with fake time for both steps and the executable; ADR 0023 and a patch changeset.
