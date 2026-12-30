# Show the causes of an error

`[error] Resource apiDb failed during acquire` hides the reason (`connect ECONNREFUSED 127.0.0.1:5432`), which sits in the error's `cause` and showed only with `--verbose`. A transient failure could not be diagnosed without a rerun.

## Phase 1 — Print the cause chain

- [x] `describeError` in the CLI formats the message and one `caused by:` line per cause (deduplicated, empty skipped, depth 5, circular-safe, `AggregateError` members, non-`Error` via `String`); `bin.ts` uses it without `--verbose`.
- [x] `--verbose` and library `error.message` are unchanged; no public symbol of `tinfra` changes.
- [x] Unit tests for the formatter and a CLI test for plain and `--verbose` output; README and CLI reference updated.

## Open questions

- Should a resource retry or back off on a transient failure such as a refused connection? Out of scope here.
