# Keep the service logs of a test run

The logs of a `tinfra test` session live in a temporary directory that is removed when the session closes, so a failing run leaves nothing to diagnose. Retention is opt-in and native: no polling, the logs are copied once, just before the resources are released.

## Phase 1 — Copy and prune on close

- [x] `tinfra test --logs <dir> [--keep-logs <n>]`: copy each `log` output of the host to `<dir>/<run id>/<name>.log` before `host.close()`, then keep the newest `n` run directories (default 10).
- [x] Public surface: only the CLI flags and the `logs` field of `TestOptions` (the CLI calls the library). Needs maintainer approval for the API report.
- [x] Document the flags and the secrets warning in the READMEs and the CLI reference; test passing, failing, retention and off by default.

## Open questions

- Logs are copied verbatim unless `--redact` is given (change `redact-test-logs`).
