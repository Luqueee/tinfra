# Prove that a test is portable

The Phase 2 gate asks that the same test runs unchanged from Vitest and from `node:test`, and with an external binding. Both work, but only separate tests covered them. No behavior changes.

## Phase 1 — One body, four runs

- [x] Run one shared test body through the CLI with both runners, against a service that Tinfra starts and against one that already exists.
- [x] Check that the owned service is gone after the run, and that the external one still answers and keeps its data.
