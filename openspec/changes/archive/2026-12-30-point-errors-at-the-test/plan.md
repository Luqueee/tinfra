# Point errors at the test

## Scope and decisions

Using `atOnce` in a real project showed two gaps in what a failed test prints:

- The trace had only frames of Tinfra and Effect, so no runner could show the line of the test. `survives` had no trace at all, for that reason.
- When `read` was the same as in an order and only what was accepted differed, the message did not show what `read` returned. In one of five known bugs, that value is what explains the failure.

Both functions now remember their caller before they start and put that trace in the `TinfraError` they reject with. An error that is not a `TinfraError`, such as a defect of Tinfra, keeps its own trace, and so does `cause`. `Error.captureStackTrace` exists in Node and Bun. No new API.

Tried on the packaged 0.10.0 before writing it: Vitest and `bun:test` show the code of the line, and `node:test` its file and line.

**Not in this change:** other functions that reject from an Effect, and a `signal` from the test runners, which needs a public API.

## Phase 1

- [x] Capture the caller in `runtime/resources`, next to `TinfraError`, and use it in `atOnce` and `survives`.
- [x] Show what `read` returned when only what was accepted differs.
- [x] Update the specs and the changeset.
- [x] Run `bun run verify:fast`.
